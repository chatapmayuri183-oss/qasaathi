// Roles in a project, invitations by email, results from API collections and CI jobs, and Jira.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { config } from '../src/config.js';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { outbox } from '../src/notify.js';
import { readJUnit } from '../src/utils/automated.js';

const H = { 'X-Requested-With': 'testpilot' };
const TOKEN = 'fake-jira-token-1234';
const lead = request.agent(app); const second = request.agent(app); const outsider = request.agent(app);
let base; let ids; let secondId; let server; let host; const issues = {};
const call = (method) => (a, path, body = {}) => a[method](`${base}${path}`).set(H).send(body);
const [post, patch, put, del] = ['post', 'patch', 'put', 'delete'].map(call);
const get = async (a, path) => (await a.get(`${base}${path}`)).body.data;
const register = async (a, name, email) => (await a.post('/api/auth/register').set(H).send({ name, email, password: 'Passw0rd!' })).body.data.id;
const xml = (a, path, body) => a.post(`${base}${path}`).set(H).set('Content-Type', 'application/xml').send(body);

before(async () => {
  process.env.MAIL_TRANSPORT = 'memory';
  // A stand-in for Jira (and for an API under test).
  server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url === '/health') return send(200, { ok: true });
    if (req.headers.authorization !== `Basic ${Buffer.from(`qa@jira.test:${TOKEN}`).toString('base64')}`) return send(401, {});
    if (req.url === '/rest/api/2/project/SHOP') return send(200, { name: 'Web shop', issueTypes: [{ name: 'Bug' }, { name: 'Task' }] });
    if (req.method === 'POST' && req.url === '/rest/api/2/issue') { const key = `SHOP-${Object.keys(issues).length + 1}`; issues[key] = { ...JSON.parse(body).fields, status: 'To Do' }; return send(201, { key }); }
    const key = /^\/rest\/api\/2\/issue\/([^?]+)/.exec(req.url)?.[1];
    return issues[key] ? send(200, { key, fields: { status: { name: issues[key].status } } }) : send(404, { errorMessages: ['Issue does not exist'] });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  host = `127.0.0.1:${server.address().port}`;
  config.allowedPrivateHosts.push(host);
  await register(lead, 'Lena Lead', 'lena@conn.test'); secondId = await register(second, 'Sam Second', 'sam@conn.test'); await register(outsider, 'Olga Out', 'olga@conn.test');
  base = `/api/projects/${(await lead.post('/api/projects').set(H).send({ name: 'Connections', key: 'CONN' })).body.data.id}`;
  ids = [];
  for (const title of ['Login works', 'Search works', 'Pay works']) ids.push((await post(lead, '/testcases', { title, steps: ['Go'], expectedResult: 'ok' })).body.data.id);
});
after(async () => { server.close(); await prisma.$disconnect(); });

test('project roles: a viewer reads, a developer works on bugs only, a lead manages the team', async () => {
  await post(lead, '/members', { email: 'sam@conn.test', role: 'VIEWER' });
  const role = (r) => patch(lead, `/members/${secondId}`, { role: r });
  assert.equal((await get(second, '/testcases')).items.length, 3);
  assert.equal((await post(second, '/bugs', { title: 'Not allowed' })).status, 403);
  await role('DEVELOPER');
  assert.equal((await post(second, '/bugs', { title: 'Allowed' })).status, 201);
  for (const [path, body] of [['/testcases', { title: 'No way', expectedResult: 'x' }], ['/runs', { name: 'No way' }], ['/suites', { name: 'No way' }], ['/members', { email: 'olga@conn.test' }]]) assert.equal((await post(second, path, body)).status, 403, path);
  await role('TESTER');
  assert.equal((await post(second, '/suites', { name: 'Fine' })).status, 201);
  assert.equal((await post(second, '/members', { email: 'olga@conn.test' })).status, 403);
  await role('LEAD');
  assert.equal((await patch(second, '', { description: 'Changed by a lead' })).status, 200);
  assert.equal((await del(second, '')).status, 403); // only its creator deletes a project
  const creator = (await get(second, '')).members.find((m) => m.email === 'lena@conn.test');
  assert.equal(creator.projectRole, 'LEAD');
  assert.equal((await patch(second, `/members/${creator.id}`, { role: 'VIEWER' })).status, 400);
  await role('TESTER');
});

test('invitations: emailed link, works once, only for the invited email, and can be taken back', async () => {
  outbox.length = 0;
  const made = (await post(lead, '/members', { email: 'New@conn.test', role: 'DEVELOPER' })).body.data;
  assert.equal(made.invited, true);
  assert.ok(outbox[0].text.includes(made.link));
  const token = made.link.split('/').at(-1);
  const info = await request(app).get(`/api/invites/${token}`);
  assert.deepEqual([info.body.data.project.key, info.body.data.email, info.body.data.registered], ['CONN', 'new@conn.test', false]);
  assert.equal((await outsider.post(`/api/invites/${token}/accept`).set(H)).status, 403);
  // Registering with the invited address is not enough: only the link lets someone in.
  const invited = request.agent(app); await register(invited, 'Nia New', 'new@conn.test');
  assert.equal((await invited.get(base)).status, 404);
  assert.equal((await invited.post(`/api/invites/${token}/accept`).set(H)).status, 200);
  assert.equal((await get(invited, '')).myRole, 'DEVELOPER');
  assert.equal((await request(app).get(`/api/invites/${token}`)).status, 404);
  const other = (await post(lead, '/members', { email: 'gone@conn.test' })).body.data.link.split('/').at(-1);
  const [pending] = (await get(lead, '')).invites;
  assert.equal(pending.tokenHash, undefined);
  assert.equal((await get(second, '')).invites.length, 0); // only leads see who is invited
  await del(lead, `/invites/${pending.id}`);
  assert.equal((await request(app).get(`/api/invites/${other}`)).status, 404);
});

const REPORT = `<?xml version="1.0"?><testsuites><testsuite name="login.spec.ts">
  <testcase classname="login.spec.ts" name="CONN-TC-001 login works" time="1"/>
  <testcase classname="login.spec.ts" name="conn-tc-001 login works on a phone"><failure message="Expected 200 &amp; got 500">at line 3</failure></testcase>
  <testcase classname="pay.spec.ts" name="pays by card"/><testcase classname="pay.spec.ts" name="CONN-TC-0019 is another test"><skipped/></testcase>
</testsuite></testsuites>`;

test('a JUnit report: matched by ID, a failure wins, links are remembered, and missing test cases can be added', async () => {
  const preview = (await xml(lead, '/imports/junit?preview=1', REPORT)).body.data;
  assert.deepEqual(preview.map((t) => t.testCase?.code || null), ['CONN-TC-001', 'CONN-TC-001', null, null]);
  await put(lead, '/imports/links', { links: [{ name: preview[2].key, testCaseId: ids[2] }] });
  const release = (await post(lead, '/releases', { name: '1.0' })).body.data;
  const done = (await xml(lead, '/imports/junit?build=77&release=1.0', REPORT)).body.data;
  assert.deepEqual([done.passed, done.failed, done.unmatchedCount], [1, 1, 1]);
  const run = await get(lead, `/runs/${done.run.code}`);
  assert.deepEqual([run.state, run.build, run.releaseId, run.counts.FAILED], ['CLOSED', '77', release.id, 1]);
  const login = await get(lead, `/testcases/${ids[0]}`);
  assert.equal(login.status, 'FAILED'); assert.equal(login.executions[0].source, 'CI');
  assert.match(login.executions[0].actualResult, /Expected 200 & got 500/);
  assert.equal((await get(lead, `/releases/${release.id}`)).counts.FAILED, 1); // counts in the release
  const all = (await xml(lead, '/imports/junit?create=1', REPORT)).body.data;
  assert.equal(all.unmatchedCount, 0);
  assert.equal((await get(lead, '/testcases')).total, 4);
  assert.equal((await xml(lead, '/imports/junit?create=1', REPORT)).body.data.results.length, 3); // found again, not added twice
  assert.equal((await get(lead, '/testcases')).total, 4);
});

test('reports that are not JUnit, or try to attack the server, are refused', () => {
  for (const bad of ['hello', '<a/>', '<testsuite name="x"/>', '<!DOCTYPE x [<!ENTITY a "b">]><testsuite><testcase name="&a;"/></testsuite>']) assert.throws(() => readJUnit(bad), { status: 400 });
});

test('a CI token sends results to its own project only, is never shown again, and stops with the rights of its owner', async () => {
  assert.equal((await post(second, '/imports/tokens', { name: 'GitHub' })).status, 403);
  await patch(lead, `/members/${secondId}`, { role: 'LEAD' });
  const { token, id } = (await post(second, '/imports/tokens', { name: 'GitHub' })).body.data;
  const send = (t) => request(app).post('/api/ci/junit').set('Authorization', `Bearer ${t}`).set('Content-Type', 'application/xml').send(REPORT);
  const sent = await send(token);
  assert.equal(sent.status, 201); assert.equal(sent.body.data.failed, 1); assert.match(sent.body.data.link, /CONN-RUN-/);
  assert.equal((await send(`plim_${'0'.repeat(48)}`)).status, 401);
  assert.equal(JSON.stringify(await get(lead, '/imports/tokens')).includes(token), false);
  assert.equal((await request(app).get(base).set('Authorization', `Bearer ${token}`)).status, 401);
  await patch(lead, `/members/${secondId}`, { role: 'VIEWER' });
  assert.equal((await send(token)).status, 403);
  await patch(lead, `/members/${secondId}`, { role: 'TESTER' });
  assert.equal((await send(token)).status, 201);
  await del(lead, `/imports/tokens/${id}`);
  assert.equal((await send(token)).status, 401);
});

test('an API collection gives its test cases a result, also inside an open test run', async () => {
  const run = (await post(lead, '/runs', { name: 'API round', select: { mode: 'ids', ids: [ids[1]] } })).body.data;
  const saved = { method: 'GET', url: `http://${host}/health`, collection: 'Smoke', name: 'Search answers', testCaseId: ids[1], assertions: [{ type: 'status', expected: '200' }] };
  assert.equal((await post(lead, '/api-tests/saved', saved)).status, 201);
  const theirs = `/api/projects/${(await outsider.post('/api/projects').set(H).send({ name: 'Other', key: 'CONO' })).body.data.id}`;
  assert.equal((await outsider.post(`${theirs}/api-tests/saved`).set(H).send(saved)).status, 400); // never across projects
  const done = (await post(lead, '/api-tests/run-collection', { collection: 'Smoke', testRunId: run.id })).body.data;
  assert.deepEqual(done.testCases.map((t) => [t.code, t.status]), [['CONN-TC-002', 'PASSED']]);
  assert.equal((await get(lead, `/runs/${run.id}`)).counts.PASSED, 1);
  assert.equal((await get(lead, `/testcases/${ids[1]}`)).executions[0].source, 'API');
});

test('Jira: connect, create an issue from a bug, link one, read its status; the token stays secret', async () => {
  const bug = (await post(lead, '/bugs', { title: 'Pay button is dead', steps: 'Press Pay', severity: 'HIGH' })).body.data;
  const details = { baseUrl: `http://${host}/browse/SHOP-1`, email: 'qa@jira.test', token: TOKEN, projectKey: 'shop' };
  assert.equal((await post(lead, `/bugs/${bug.id}/jira`)).status, 409);
  assert.equal((await put(second, '/jira', details)).status, 403);
  assert.equal((await put(lead, '/jira', { ...details, baseUrl: 'http://example.com' })).status, 400); // https only
  assert.match((await put(lead, '/jira', { ...details, token: 'wrong' })).body.message, /did not accept/);
  assert.match((await put(lead, '/jira', { ...details, issueType: 'Defect' })).body.message, /It has: Bug, Task/);
  const connected = await put(lead, '/jira', details);
  assert.equal(connected.status, 200, connected.body.message);
  assert.equal(JSON.stringify([connected.body, await get(lead, '/jira')]).includes(TOKEN), false);
  assert.equal((await prisma.jiraConnection.findFirst()).token.includes(TOKEN), false);
  assert.equal((await put(lead, '/jira', { ...details, token: '', baseUrl: 'https://evil.example.com' })).status, 400); // the saved token never goes to a new address
  assert.equal((await put(lead, '/jira', { ...details, token: '', issueType: 'task' })).body.data.issueType, 'Task');
  const made = (await post(second, `/bugs/${bug.id}/jira`)).body.data;
  assert.deepEqual([made.jiraKey, made.jiraStatus, made.jiraUrl], ['SHOP-1', 'To Do', `http://${host}/browse/SHOP-1`]);
  assert.match(issues['SHOP-1'].description, /Press Pay[\s\S]*Severity:\nHigh/);
  assert.equal((await post(lead, `/bugs/${bug.id}/jira`)).status, 409); // never twice
  issues['SHOP-1'].status = 'Done';
  assert.equal((await post(lead, `/bugs/${bug.id}/jira/refresh`)).body.data.jiraStatus, 'Done');
  await del(lead, `/bugs/${bug.id}/jira`);
  assert.equal((await post(lead, `/bugs/${bug.id}/jira`, { issue: 'https://x.atlassian.net/browse/SHOP-1?a=1' })).body.data.jiraKey, 'SHOP-1');
  await del(lead, `/bugs/${bug.id}/jira`);
  assert.equal((await post(lead, `/bugs/${bug.id}/jira`, { issue: 'SHOP-99' })).body.message, 'Jira says: Issue does not exist');
});
