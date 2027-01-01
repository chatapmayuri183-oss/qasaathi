import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { coverageOf } from '../src/routes/requirements.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
let base, other;
after(() => prisma.$disconnect());

const tc = async (title, extra = {}) => (await qa.post(`${base}/testcases`).set(H).send({ title, expectedResult: 'ok', ...extra })).body.data;
const run = (id, status) => qa.post(`${base}/testcases/${id}/execute`).set(H).send({ status, actualResult: status === 'FAILED' ? 'broken' : '' });

test('setup', async () => {
  await qa.post('/api/auth/register').set(H).send({ name: 'Req QA', email: 'req@x.test', password: 'Passw0rd!' });
  base = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Req Project', key: 'REQP' })).body.data.id}`;
  other = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Other', key: 'OTHR' })).body.data.id}`;
});

test('coverage rules', () => {
  assert.equal(coverageOf([]), 'UNCOVERED');
  assert.equal(coverageOf([{ status: 'NOT_RUN' }]), 'NOT_RUN');
  assert.equal(coverageOf([{ status: 'PASSED' }, { status: 'NOT_RUN' }]), 'IN_PROGRESS');
  assert.equal(coverageOf([{ status: 'PASSED' }, { status: 'PASSED' }]), 'PASSING');
  assert.equal(coverageOf([{ status: 'PASSED' }, { status: 'BLOCKED' }]), 'BLOCKED');
  assert.equal(coverageOf([{ status: 'BLOCKED' }, { status: 'FAILED' }]), 'FAILING');
});

test('create, validate, import requirements with sequential IDs', async () => {
  const a = await qa.post(`${base}/requirements`).set(H).send({ title: 'User can log in', acceptanceCriteria: 'Valid users reach the dashboard', priority: 'P0' });
  assert.equal(a.status, 201);
  assert.equal(a.body.data.code, 'REQP-REQ-001');
  assert.equal((await qa.post(`${base}/requirements`).set(H).send({ title: 'x' })).status, 400);
  const bad = await qa.post(`${base}/requirements/import`).set(H).send({ csv: 'title,priority\nGood one,p1\nNo,p9' });
  assert.equal(bad.status, 400);
  const good = await qa.post(`${base}/requirements/import`).set(H).send({ csv: 'title,priority,status\nUser can reset password,p1,approved\nOld feature,p3,obsolete' });
  assert.equal(good.body.data.imported, 2);
  const list = (await qa.get(`${base}/requirements`)).body.data;
  assert.deepEqual(list.map((r) => r.code), ['REQP-REQ-001', 'REQP-REQ-002', 'REQP-REQ-003']);
});

test('links, auto-link by requirement ID, coverage through executions, RTM summary', async () => {
  const [login, reset] = (await qa.get(`${base}/requirements`)).body.data;
  const t1 = await tc('Login works');
  const t2 = await tc('Login rejects wrong password');
  const foreign = (await qa.post(`${other}/testcases`).set(H).send({ title: 'Elsewhere', expectedResult: 'ok' })).body.data;

  assert.equal((await qa.put(`${base}/requirements/${login.id}/test-cases`).set(H).send({ testCaseIds: [t1.id, foreign.id] })).status, 400);
  const linked = await qa.put(`${base}/requirements/${login.id}/test-cases`).set(H).send({ testCaseIds: [t1.id, t2.id, t1.id] });
  assert.deepEqual(linked.body.data.testCases.map((t) => t.code), [t1.code, t2.code]);
  assert.equal(linked.body.data.coverage, 'NOT_RUN');

  const t3 = await tc('Reset email is sent', { requirementRef: 'reqp-req-002' }); // auto-link, any case
  assert.deepEqual((await qa.get(`${base}/testcases/${t3.id}`)).body.data.requirements.map((r) => r.code), ['REQP-REQ-002']);
  await qa.post(`${base}/testcases/import`).set(H).send({ csv: 'title,expectedResult,requirementRef\nReset link expires,link rejected,REQP-REQ-002' });

  await run(t1.id, 'PASSED');
  assert.equal((await qa.get(`${base}/requirements/${login.id}`)).body.data.coverage, 'IN_PROGRESS');
  await run(t2.id, 'FAILED');
  assert.equal((await qa.get(`${base}/requirements/${login.id}`)).body.data.coverage, 'FAILING');
  await run(t2.id, 'PASSED');

  const { rows, summary } = (await qa.get(`${base}/requirements/rtm`)).body.data;
  assert.equal(rows.find((r) => r.id === login.id).coverage, 'PASSING');
  assert.equal(rows.find((r) => r.id === reset.id).testCases.length, 2);
  // 2 active requirements (1 obsolete excluded), both covered, 1 passing
  assert.deepEqual([summary.total, summary.obsolete, summary.covered, summary.coveragePercent, summary.passingPercent], [2, 1, 2, 100, 50]);

  const csv = await qa.get(`${base}/requirements/rtm/export`);
  assert.match(csv.text, /REQP-REQ-001,User can log in,P0,MEDIUM,DRAFT,PASSING/);
});

test('edit, delete, and viewers are read-only', async () => {
  const [first] = (await qa.get(`${base}/requirements`)).body.data;
  assert.equal((await qa.patch(`${base}/requirements/${first.id}`).set(H).send({ status: 'APPROVED' })).body.data.status, 'APPROVED');
  const viewer = request.agent(app);
  await viewer.post('/api/auth/register').set(H).send({ name: 'Req Viewer', email: 'req-viewer@x.test', password: 'Passw0rd!' });
  await prisma.user.update({ where: { email: 'req-viewer@x.test' }, data: { role: 'VIEWER' } });
  await qa.post(`${base}/members`).set(H).send({ email: 'req-viewer@x.test' });
  assert.equal((await viewer.get(`${base}/requirements/rtm`)).status, 200);
  assert.equal((await viewer.post(`${base}/requirements`).set(H).send({ title: 'Nope nope' })).status, 403);
  const tmp = (await qa.post(`${base}/requirements`).set(H).send({ title: 'Temporary' })).body.data;
  assert.equal((await qa.delete(`${base}/requirements/${tmp.id}`).set(H)).status, 200);
  assert.equal((await qa.get(`${base}/requirements/${tmp.id}`)).status, 404);
});
