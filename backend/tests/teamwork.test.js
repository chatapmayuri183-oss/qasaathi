// Step results and screenshots, bulk changes, folders, search, release readiness, My work, bug history and mentions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const lead = request.agent(app); const dev = request.agent(app); const outsider = request.agent(app);
let base; let devId; let ids;
const post = (a, path, body = {}) => a.post(`${base}${path}`).set(H).send(body);
const patch = (a, path, body) => a.patch(`${base}${path}`).set(H).send(body);
const put = (a, path, body) => a.put(`${base}${path}`).set(H).send(body);
const get = async (a, path) => (await a.get(`${base}${path}`)).body.data;
const register = async (a, name) => (await a.post('/api/auth/register').set(H).send({ name, email: `${name.split(' ')[0].toLowerCase()}@team.test`, password: 'Passw0rd!' })).body.data.id;

before(async () => {
  await register(lead, 'Tara Lead'); devId = await register(dev, 'Dev Kumar'); await register(outsider, 'Omar Out');
  base = `/api/projects/${(await lead.post('/api/projects').set(H).send({ name: 'Team', key: 'TEAM' })).body.data.id}`;
  await post(lead, '/members', { email: 'dev@team.test' });
  ids = [];
  for (const title of ['Alpha', 'Beta', 'Gamma']) ids.push((await post(lead, '/testcases', { title, priority: title === 'Alpha' ? 'P0' : 'P1', steps: ['One', 'Two'], stepExpected: ['First ok', ''], expectedResult: 'ok' })).body.data.id);
});
after(() => prisma.$disconnect());

test('each step keeps its expected result, also in the saved history', async () => {
  const run = (await post(lead, `/testcases/${ids[0]}/execute`, { status: 'PASSED' })).body.data;
  assert.deepEqual(run.snapshot.stepExpected, ['First ok', '']);
  assert.equal((await patch(lead, `/testcases/${ids[0]}`, { stepExpected: ['First ok', 'Second ok'] })).body.data.version, 2);
});

test('screenshots on a result: checked by content, private to the project, and copied to the bug', async () => {
  const failed = (await post(dev, `/testcases/${ids[1]}/execute`, { status: 'FAILED', actualResult: 'Broken' })).body.data;
  const url = `${base}/testcases/results/${failed.id}/attachments`;
  const up = (body, name) => dev.post(url).set(H).set('Content-Type', 'image/png').set('X-File-Name', name).send(body);
  const file = (await up(PNG, 'proof.png')).body.data;
  assert.equal(file.mimeType, 'image/png');
  assert.equal((await up(Buffer.from([1, 2, 3, 0, 255]), 'fake.png')).status, 415);
  assert.equal((await lead.get(`${url}/${file.id}`)).headers['content-type'], 'image/png');
  assert.equal((await outsider.get(`${url}/${file.id}`)).status, 404);
  assert.equal((await get(lead, `/testcases/${ids[1]}`)).executions[0].attachments.length, 1);
  const bug = (await post(dev, '/bugs', { title: 'Beta is broken', testCaseId: ids[1], executionId: failed.id })).body.data;
  assert.equal((await get(dev, `/bugs/${bug.id}`)).attachments[0].fileName, 'proof.png');
});

test('folders: subfolders are included, same name is fine elsewhere, no loops, deleting keeps the test cases', async () => {
  const suite = async (name, parentId) => (await post(lead, '/suites', { name, parentId })).body.data;
  const shop = await suite('Shop'); const cart = await suite('Cart', shop.id); const other = await suite('Other');
  assert.equal((await post(lead, '/suites', { name: 'cart', parentId: shop.id })).status, 409);
  assert.equal((await post(lead, '/suites', { name: 'Cart', parentId: other.id })).status, 201);
  assert.equal((await patch(lead, `/suites/${shop.id}`, { parentId: cart.id })).status, 400);
  assert.equal((await post(lead, '/testcases/bulk', { ids: ids.slice(0, 2), suiteId: cart.id })).body.data.changed, 2);
  assert.equal((await get(lead, `/testcases?suiteId=${shop.id}`)).total, 2);
  assert.equal((await get(lead, '/testcases?suiteId=none')).total, 1);
  assert.equal((await post(lead, '/runs/preview', { mode: 'filter', suiteId: shop.id })).body.data.count, 2);
  await lead.delete(`${base}/suites/${cart.id}`).set(H);
  assert.equal((await get(lead, `/testcases/${ids[0]}`)).suiteId, shop.id);
});

test('bulk changes touch only the chosen items of this project', async () => {
  const mine = (await outsider.post('/api/projects').set(H).send({ name: 'Elsewhere', key: 'ELSE' })).body.data.id;
  const foreign = (await outsider.post(`/api/projects/${mine}/testcases`).set(H).send({ title: 'Foreign', expectedResult: 'x' })).body.data.id;
  assert.equal((await post(lead, '/testcases/bulk', { ids: [ids[2], foreign], priority: 'P3' })).body.data.changed, 1);
  assert.equal((await post(lead, '/testcases/bulk', { ids: [ids[2]] })).status, 400, 'nothing chosen to change');
  assert.equal((await get(lead, `/testcases/${ids[2]}`)).suiteId, null, 'an untouched field stays as it is');
  const a = (await post(lead, '/bugs', { title: 'Bulk one' })).body.data.id;
  const b = (await post(lead, '/bugs', { title: 'Bulk two', assigneeId: devId })).body.data.id;
  assert.deepEqual((await post(lead, '/bugs/bulk', { ids: [a, b], assigneeId: devId, severity: 'LOW' })).body.data, { changed: 2, skipped: 0 });
  assert.deepEqual((await post(lead, '/bugs/bulk', { ids: [a, b], status: 'IN_PROGRESS' })).body.data, { changed: 1, skipped: 1 });
});

test('bug history says who changed what, and mentions and comments notify the right people once', async () => {
  const bug = (await post(lead, '/bugs', { title: 'History' })).body.data;
  await patch(dev, `/bugs/${bug.id}`, { severity: 'CRITICAL', assigneeId: devId, description: 'more' });
  const { events } = await get(lead, `/bugs/${bug.id}`);
  assert.deepEqual(events.map((e) => [e.user.name, e.field, e.from, e.to]), [['Dev Kumar', 'severity', 'MEDIUM', 'CRITICAL'], ['Dev Kumar', 'description', '', ''], ['Dev Kumar', 'assignee', '', 'Dev Kumar']]);
  const outsiderId = (await outsider.get('/api/auth/me')).body.data.id;
  await post(lead, `/bugs/${bug.id}/comments`, { body: '@Dev Kumar please look', mentions: [devId, outsiderId] });
  const heard = (await dev.get('/api/notifications')).body.data.items.filter((n) => n.link === `/bugs/${bug.code}`);
  assert.deepEqual(heard.map((n) => n.type), ['mention'], 'mentioned, so no second notification for the same comment');
  assert.equal((await outsider.get('/api/notifications')).body.data.items.length, 0, 'someone outside the project hears nothing');
  await post(dev, `/bugs/${bug.id}/comments`, { body: 'On it' });
  assert.ok((await lead.get('/api/notifications')).body.data.items.some((n) => n.type === 'bugComment'));
});

test('search finds IDs and words, only in my projects', async () => {
  const find = async (a, q) => (await a.get('/api/search').query({ q })).body.data;
  assert.equal((await find(lead, 'team-tc-001'))[0].link, '/test-cases/TEAM-TC-001');
  assert.deepEqual((await find(lead, 'broken beta')).map((r) => r.type), ['Bug']);
  assert.deepEqual(await find(outsider, 'beta'), []);
  assert.deepEqual(await find(lead, 'a'), []);
});

test('is it safe to ship: works without a release, follows the release being tested, and stays inside the project', async () => {
  const id = (await lead.post('/api/projects').set(H).send({ name: 'Ship', key: 'SHIP' })).body.data.id;
  const send = async (path, body) => (await lead.post(`/api/projects/${id}${path}`).set(H).send(body)).body.data;
  const ship = async () => (await lead.get(`/api/dashboard/ship/${id}`)).body.data;
  const states = (d) => d.checkpoints.map((c) => c.state).join(' ');
  assert.equal((await outsider.get(`/api/dashboard/ship/${id}`)).status, 404);
  let d = await ship();
  assert.deepEqual([d.release, d.total, d.ready], [null, 0, false]);
  const tc = await send('/testcases', { title: 'Pays by card', priority: 'P0', steps: ['Pay'], expectedResult: 'Paid' });
  await send(`/testcases/${tc.id}/execute`, { status: 'PASSED' });
  await send('/requirements', { title: 'Pay by card' });
  d = await ship();
  assert.equal(d.ready, true);
  assert.equal(states(d), 'open ok ok open', 'a requirement without a test is shown, but is no rule');
  await send('/bugs', { title: 'Paid twice', severity: 'HIGH' });
  assert.equal(states(await ship()), 'open ok open open');
  await send('/bugs', { title: 'Card number in the log', severity: 'CRITICAL' });
  d = await ship();
  assert.equal(states(d), 'open ok stop open');
  assert.equal(d.checkpoints[2].text, '1 critical and 1 high open');
  assert.equal(d.missing, 1);
  // A release being tested takes over, and only its own runs count.
  const release = await send('/releases', { name: '1.0', status: 'TESTING' });
  d = await ship();
  assert.deepEqual([d.release.id, d.total, d.started], [release.id, 0, false]);
});

test('release readiness: rules, a retest in a later run, the decision, and the read-only link', async () => {
  await prisma.bug.updateMany({ where: { projectId: base.split('/').pop() }, data: { archivedAt: new Date() } });
  const release = (await post(lead, '/releases', { name: '2.0' })).body.data;
  assert.equal((await get(lead, `/releases/${release.id}`)).ready, false, 'nothing tested yet');
  const newRun = async (select) => { const r = (await post(lead, '/runs', { name: 'Round', releaseId: release.id, select })).body.data; return { ...r, items: (await get(lead, `/runs/${r.id}`)).items }; };
  const mark = (run, i, status) => post(lead, `/runs/${run.id}/items/${run.items[i].id}/execute`, { status, actualResult: 'seen' });
  const one = await newRun({ mode: 'all' });
  for (const [i, s] of ['FAILED', 'PASSED', 'PASSED'].entries()) await mark(one, i, s);
  let r = await get(dev, `/releases/${release.id}`);
  assert.deepEqual([r.ready, r.checks.filter((c) => !c.ok).map((c) => c.key), r.problems.length], [false, ['passRate', 'p0Passed'], 1]);
  const two = await newRun({ mode: 'run', fromRunId: one.id, statuses: ['FAILED'] });
  assert.equal((await get(lead, `/releases/${release.id}`)).counts.FAILED, 1, 'a planned retest does not hide the failure');
  await mark(two, 0, 'PASSED');
  r = await get(lead, `/releases/${release.id}`);
  assert.deepEqual([r.ready, r.total, r.passRate], [true, 3, 100]);

  assert.equal((await put(dev, `/releases/${release.id}/rules`, { passRate: 10 })).status, 403);
  await put(lead, `/releases/${release.id}/rules`, { coverage: 80 });
  assert.equal((await get(lead, `/releases/${release.id}`)).ready, false);
  await put(lead, `/releases/${release.id}/decision`, { decision: 'GO', note: 'Coverage comes next week' });

  assert.equal((await post(dev, `/releases/${release.id}/share`)).status, 403);
  const { shareToken } = (await post(lead, `/releases/${release.id}/share`)).body.data;
  const shared = await request(app).get(`/api/share/releases/${shareToken}`);
  assert.equal(shared.status, 200);
  assert.deepEqual([shared.body.data.decision, shared.body.data.project.key], ['GO', 'TEAM']);
  assert.ok(!/Tara|Dev Kumar|@team|shareToken/.test(JSON.stringify(shared.body)), 'no names, emails or tokens');
  assert.ok(!('shareToken' in (await get(dev, '/releases'))[0]));
  await lead.delete(`${base}/releases/${release.id}/share`).set(H);
  assert.equal((await request(app).get(`/api/share/releases/${shareToken}`)).status, 404);
});

test('My work lists my open tests, my bugs and the fixes I must check', async () => {
  const run = (await post(lead, '/runs', { name: 'For Dev', assigneeId: devId, select: { mode: 'ids', ids: ids.slice(0, 2) } })).body.data;
  const bug = (await post(dev, '/bugs', { title: 'Mine to check', assigneeId: devId })).body.data;
  let work = (await dev.get('/api/dashboard/my-work')).body.data;
  assert.deepEqual([work.runs.find((r) => r.code === run.code).left, work.bugs.some((b) => b.code === bug.code)], [2, true]);
  for (const status of ['IN_PROGRESS', 'FIXED']) await patch(dev, `/bugs/${bug.id}`, { status });
  work = (await dev.get('/api/dashboard/my-work')).body.data;
  assert.deepEqual(work.retest.map((b) => b.code), [bug.code]);
  assert.equal((await outsider.get('/api/dashboard/my-work')).body.data.runs.length, 0);
  const all = (await outsider.get(`/api/dashboard?projectId=${base.split('/').pop()}`)).body.data;
  assert.equal(all.totals.testCases, 0, 'the project filter never opens a project I am not in');
});

test('the sample project is complete, private and can be deleted by its owner', async () => {
  const sample = (await outsider.post('/api/projects/sample').set(H).send({})).body.data;
  const url = `/api/projects/${sample.id}`;
  const [release] = (await outsider.get(`${url}/releases`)).body.data;
  const ready = (await outsider.get(`${url}/releases/${release.id}`)).body.data;
  assert.deepEqual([ready.total, ready.counts.FAILED, ready.severities.CRITICAL, ready.ready], [7, 1, 1, false]);
  assert.equal((await outsider.post(`${url}/testcases`).set(H).send({ title: 'Next one', expectedResult: 'x' })).body.data.code, `${sample.key}-TC-008`);
  assert.equal((await lead.get(url)).status, 404);
  assert.equal((await outsider.get('/api/dashboard/guide')).body.data.result, true);
  assert.equal((await outsider.delete(url).set(H)).status, 200);
});
