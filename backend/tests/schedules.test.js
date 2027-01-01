// Scheduled runs and unstable tests.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { nextRun, runDue } from '../src/scheduler.js';

const H = { 'X-Requested-With': 'testpilot' };
const lead = request.agent(app); const tester = request.agent(app); const outsider = request.agent(app);
let base; let projectId; let testerId; let server; let host; let healthy = true;
const send = (a, method, path, body = {}) => a[method](`${base}${path}`).set(H).send(body);
const made = (res) => { assert.ok(res.status < 300, `${res.status} ${res.body.message}`); return res.body.data; };
const register = async (a, name, email) => (await a.post('/api/auth/register').set(H).send({ name, email, password: 'Passw0rd!' })).body.data.id;
const when = { days: [0, 1, 2, 3, 4, 5, 6], time: '09:30', timezone: 'Asia/Kolkata' };
const due = (id) => prisma.schedule.update({ where: { id }, data: { nextRunAt: new Date(Date.now() - 5 * 86_400_000) } });
const read = (id) => prisma.schedule.findUnique({ where: { id } });

before(async () => {
  server = http.createServer((_q, r) => { r.writeHead(healthy ? 200 : 500); r.end('{}'); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  host = `127.0.0.1:${server.address().port}`; config.allowedPrivateHosts.push(host);
  await register(lead, 'Lia Lead', 'lia@sched.test'); testerId = await register(tester, 'Tom Tester', 'tom@sched.test'); await register(outsider, 'Oz Out', 'oz@sched.test');
  projectId = made(await lead.post('/api/projects').set(H).send({ name: 'Schedules', key: 'SCHD' })).id; base = `/api/projects/${projectId}`;
  made(await send(lead, 'post', '/members', { email: 'tom@sched.test', role: 'TESTER' }));
});
after(async () => { server.close(); await prisma.$disconnect(); });

test('the next time follows the chosen days, the time zone and clock changes', () => {
  const at = (s, from) => nextRun(s, new Date(from)).toISOString();
  assert.equal(at(when, '2027-01-04T03:59:00Z'), '2027-01-04T04:00:00.000Z'); // 09:30 in India
  assert.equal(at(when, '2027-01-04T04:00:00Z'), '2027-01-05T04:00:00.000Z');
  const weekdays = { days: [1, 2, 3, 4, 5], time: '08:00', timezone: 'Europe/Berlin' };
  assert.equal(at(weekdays, '2027-03-26T12:00:00Z'), '2027-03-29T06:00:00.000Z'); // Friday to Monday, summer time in between
  assert.equal(at({ days: [1], time: '23:30', timezone: 'America/New_York' }, '2027-01-05T04:00:00Z'), '2027-01-05T04:30:00.000Z'); // still Monday there
});

test('a scheduled collection runs once, gives its test case a result, and reports a failure', async () => {
  const tc = made(await send(tester, 'post', '/testcases', { title: 'Service is up', expectedResult: '200' }));
  made(await send(tester, 'post', '/api-tests/saved', { name: 'Health', collection: 'Nightly', method: 'GET', url: `http://${host}/`, testCaseId: tc.id }));
  const body = { name: 'Nightly API', kind: 'COLLECTION', target: { collection: 'Nightly' }, ...when };
  assert.equal((await send(tester, 'post', '/schedules', { ...body, target: { collection: 'Nothing' } })).status, 400);
  assert.equal((await send(tester, 'post', '/schedules', { ...body, timezone: 'Mars/Base' })).status, 400);
  assert.equal((await send(tester, 'post', '/schedules', { ...body, days: [] })).status, 400);
  assert.equal((await outsider.get(`${base}/schedules`)).status, 404);
  const s = made(await send(tester, 'post', '/schedules', body));
  assert.equal(await runDue(), 0);
  await due(s.id);
  assert.equal(await runDue(), 1, 'five missed days start one run');
  assert.equal(await runDue(), 0);
  let now = await read(s.id);
  assert.deepEqual([now.lastResult, now.lastMessage], ['PASSED', '1 of 1 requests passed']);
  assert.ok(now.nextRunAt > new Date());
  assert.equal(made(await tester.get(`${base}/testcases/${tc.id}`)).executions[0].source, 'API');
  healthy = false; await due(s.id); await runDue(); healthy = true;
  now = await read(s.id);
  assert.equal(now.lastResult, 'FAILED');
  assert.match(JSON.stringify((await tester.get('/api/notifications')).body.data), /Nightly API.* failed/);
  made(await send(tester, 'patch', `/schedules/${s.id}`, { enabled: false }));
  await due(s.id);
  assert.equal(await runDue(), 0);
  // A lead may pause it, but not make it do something else in the tester's name.
  assert.equal((await send(lead, 'patch', `/schedules/${s.id}`, { target: { collection: 'Nightly' } })).status, 403);
  assert.equal(made(await send(lead, 'patch', `/schedules/${s.id}`, { enabled: true })).name, 'Nightly API');
  assert.equal(made(await send(tester, 'post', `/schedules/${s.id}/run`)).lastResult, 'PASSED');
});

test('a scheduled test run is created with its tests, and stops when its creator may no longer test', async () => {
  const s = made(await send(tester, 'post', '/schedules', { name: 'Weekly smoke', kind: 'TEST_RUN', target: { select: { mode: 'all' }, assigneeId: testerId }, ...when }));
  await due(s.id); await runDue();
  const [run] = made(await tester.get(`${base}/runs`));
  assert.match(run.name, /^Weekly smoke \d/);
  assert.equal(run.counts.NOT_RUN, 1);
  made(await send(lead, 'patch', `/members/${testerId}`, { role: 'VIEWER' }));
  await due(s.id); await runDue();
  assert.match((await read(s.id)).lastMessage, /can no longer run tests/);
  assert.equal(made(await lead.get(`${base}/runs`)).length, 1);
  made(await send(lead, 'delete', `/schedules/${s.id}`));
});

test('tests that keep switching between passed and failed are named', async () => {
  const add = async (title, results, source = 'CI') => {
    const tc = made(await send(lead, 'post', '/testcases', { title, expectedResult: 'x' }));
    await prisma.testExecution.createMany({ data: [...results].map((r, i) => ({ testCaseId: tc.id, executedById: testerId, status: r === 'P' ? 'PASSED' : 'FAILED', source, executedAt: new Date(Date.now() - (50 - i) * 60_000) })) });
    return tc;
  };
  const shaky = await add('Shaky', 'PFPPF'); const broken = await add('Broken', 'PPPFFF'); await add('By hand', 'PFPFP', 'MANUAL'); await add('Better now', 'PFPFPPPPPPPPPPP');
  const { unstable } = made(await lead.get(`${base}/reports`)).execution;
  assert.deepEqual(unstable.map((t) => [t.title, t.results, t.switches]), [['Shaky', 'PFPPF', 3]]);
  assert.equal(made(await lead.get(`${base}/testcases/${shaky.id}`)).unstable.switches, 3);
  assert.equal(made(await lead.get(`${base}/testcases/${broken.id}`)).unstable, null);
});
