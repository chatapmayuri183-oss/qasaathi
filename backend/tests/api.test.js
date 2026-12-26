import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { isPublicIp } from '../src/utils/safeRequest.js';

const H = { 'X-Requested-With': 'testpilot' };
const agent = () => request.agent(app);
const qa = agent();
const outsider = agent();
let projectId, base, testCaseId, target, targetPort;

const register = (a, email) => a.post('/api/auth/register').set(H).send({ name: 'Test User', email, password: 'Passw0rd!' });

before(async () => {
  target = http.createServer((req, res) => {
    if (req.url === '/redirect-metadata') { res.writeHead(302, { location: 'http://169.254.169.254/latest' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ items: [{ id: 7 }], auth: req.headers.authorization || null }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => target.once('listening', r));
  targetPort = target.address().port;
});
after(async () => { target.close(); await prisma.$disconnect(); });

test('register ignores a role supplied by the client', async () => {
  const res = await qa.post('/api/auth/register').set(H).send({ name: 'QA', email: 'qa@x.test', password: 'Passw0rd!', role: 'ADMIN' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.role, 'QA_ENGINEER');
  assert.match(res.headers['set-cookie'][0], /HttpOnly/);
});

test('validation, duplicate email, bad login, missing CSRF header, anonymous access', async () => {
  assert.equal((await agent().post('/api/auth/register').set(H).send({ name: 'A', email: 'bad', password: '1' })).status, 400);
  assert.equal((await register(agent(), 'qa@x.test')).status, 409);
  assert.equal((await agent().post('/api/auth/login').set(H).send({ email: 'qa@x.test', password: 'wrong' })).status, 401);
  assert.equal((await qa.post('/api/projects').send({ name: 'No header', key: 'NH' })).status, 403);
  assert.equal((await agent().get('/api/projects')).status, 401);
});

test('project creation and isolation between users', async () => {
  const res = await qa.post('/api/projects').set(H).send({ name: 'Shop', key: 'shop' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.key, 'SHOP');
  projectId = res.body.data.id;
  base = `/api/projects/${projectId}`;
  await register(outsider, 'other@x.test');
  for (const path of ['', '/testcases', '/bugs', '/api-tests/history']) {
    assert.equal((await outsider.get(base + path)).status, 404, path);
  }
});

test('test case CRUD, unique codes under concurrency, execution rules', async () => {
  const make = (i) => qa.post(`${base}/testcases`).set(H).send({ title: `Case ${i}`, expectedResult: 'works', steps: ['one'] });
  const results = await Promise.all([1, 2, 3, 4, 5].map(make));
  assert.deepEqual(results.map((r) => r.status), [201, 201, 201, 201, 201]);
  assert.equal(new Set(results.map((r) => r.body.data.code)).size, 5);
  testCaseId = results[0].body.data.id;
  const run = (body) => qa.post(`${base}/testcases/${testCaseId}/execute`).set(H).send(body);
  assert.equal((await run({ status: 'PASSED', stepResults: ['FAILED'] })).status, 400);
  assert.equal((await run({ status: 'FAILED' })).status, 400);
  assert.equal((await run({ status: 'FAILED', actualResult: 'crashed', stepResults: ['FAILED'] })).status, 201);
  const detail = await qa.get(`${base}/testcases/${testCaseId}`);
  assert.equal(detail.body.data.status, 'FAILED');
  assert.equal(detail.body.data.executions.length, 1);
});

test('CSV import is all-or-nothing and export neutralises formulas', async () => {
  const send = (csv) => qa.post(`${base}/testcases/import`).set(H).send({ csv });
  assert.equal((await send('title,expectedResult\nGood case,ok\n,missing title')).status, 400);
  assert.equal((await qa.get(`${base}/testcases`)).body.data.total, 5);
  assert.equal((await send('title,expectedResult,steps,priority\n=HYPERLINK(1),ok,"a\nb",p1')).status, 201);
  const out = await qa.get(`${base}/testcases/export`);
  assert.match(out.text, /'=HYPERLINK/);
});

test('bug lifecycle only allows valid transitions', async () => {
  const me = (await qa.get('/api/auth/me')).body.data.id;
  const created = await qa.post(`${base}/bugs`).set(H).send({ title: 'Crash on save', severity: 'HIGH', testCaseId });
  assert.equal(created.body.data.status, 'NEW');
  const url = `${base}/bugs/${created.body.data.id}`;
  const move = (body) => qa.patch(url).set(H).send(body);
  assert.equal((await move({ status: 'CLOSED' })).status, 409);
  assert.equal((await move({ status: 'ASSIGNED' })).status, 400);
  assert.equal((await move({ status: 'ASSIGNED', assigneeId: me })).status, 200);
  for (const status of ['IN_PROGRESS', 'FIXED', 'RETEST', 'VERIFIED', 'CLOSED', 'REOPENED']) {
    assert.equal((await move({ status })).status, 200, status);
  }
  assert.equal((await qa.post(`${url}/comments`).set(H).send({ body: 'Seen again' })).status, 201);
});

test('SSRF: private and reserved addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.1.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  assert.equal(isPublicIp('8.8.8.8'), true);
});

test('SSRF: API tester blocks internal targets, including via redirect', async () => {
  const send = (url) => qa.post(`${base}/api-tests/send`).set(H).send({ method: 'GET', url });
  for (const url of [`http://127.0.0.1:${targetPort}/`, `http://localhost:${targetPort}/`, 'http://[::1]/', 'http://2130706433/', 'http://169.254.169.254/']) {
    assert.equal((await send(url)).status, 403, url);
  }
  assert.equal((await send('file:///etc/passwd')).status, 400);
  config.allowedPrivateHosts.push(`127.0.0.1:${targetPort}`);
  assert.equal((await send(`http://127.0.0.1:${targetPort}/redirect-metadata`)).status, 403);
});

test('API tester sends auth, evaluates assertions, and never stores secrets', async () => {
  const url = `http://127.0.0.1:${targetPort}/x?api_key=SECRET123`;
  const res = await qa.post(`${base}/api-tests/send`).set(H).send({
    method: 'GET', url, auth: { type: 'bearer', token: 'abc' },
    assertions: [
      { type: 'status', expected: '200' }, { type: 'json', path: 'items[0].id', expected: '7' },
      { type: 'json', path: 'auth', expected: 'Bearer abc' },
      { type: 'schema', expected: '{"type":"object","required":["items"]}' },
      { type: 'schema', expected: '{"type":"array"}' },
    ],
  });
  assert.deepEqual(res.body.data.checks.map((c) => c.passed), [true, true, true, true, false]);
  const history = await qa.get(`${base}/api-tests/history`);
  assert.doesNotMatch(history.text, /SECRET123|abc/);
  await qa.post(`${base}/api-tests/saved`).set(H).send({ name: 'n', method: 'GET', url, headers: [{ key: 'Authorization', value: 'Bearer abc' }] });
  assert.doesNotMatch((await qa.get(`${base}/api-tests/saved`)).text, /SECRET123|abc/);
});

test('viewer is read-only, dashboard counts are live, password change revokes sessions', async () => {
  const viewer = agent();
  await register(viewer, 'viewer@x.test');
  await prisma.user.update({ where: { email: 'viewer@x.test' }, data: { role: 'VIEWER' } });
  await qa.post(`${base}/members`).set(H).send({ email: 'viewer@x.test' });
  assert.equal((await viewer.get(`${base}/testcases`)).status, 200);
  assert.equal((await viewer.post(`${base}/testcases`).set(H).send({ title: 'Nope', expectedResult: 'x' })).status, 403);
  assert.equal((await viewer.get('/api/auth/users')).status, 403);

  const dash = (await qa.get('/api/dashboard')).body.data;
  assert.equal(dash.totals.testCases, 6);
  assert.equal(dash.totals.failed, 1);
  assert.equal(dash.totals.openBugs, 1);

  const second = agent();
  await second.post('/api/auth/login').set(H).send({ email: 'qa@x.test', password: 'Passw0rd!' });
  await qa.post('/api/auth/change-password').set(H).send({ currentPassword: 'Passw0rd!', newPassword: 'N3wPassword!' });
  assert.equal((await second.get('/api/auth/me')).status, 401);
  assert.equal((await qa.get('/api/auth/me')).status, 200);
});
