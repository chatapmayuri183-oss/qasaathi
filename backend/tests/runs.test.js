// Test runs, safe history, bug closing reasons and the retest loop.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const lead = request.agent(app);
const tester = request.agent(app);
let base; let testerId; let cases;
const post = (a, path, body = {}) => a.post(`${base}${path}`).set(H).send(body);
const patch = (a, path, body) => a.patch(`${base}${path}`).set(H).send(body);
const get = async (a, path) => (await a.get(`${base}${path}`)).body.data;

before(async () => {
  await lead.post('/api/auth/register').set(H).send({ name: 'Run Lead', email: 'run-lead@x.test', password: 'Passw0rd!' });
  testerId = (await tester.post('/api/auth/register').set(H).send({ name: 'Run Tester', email: 'run-tester@x.test', password: 'Passw0rd!' })).body.data.id;
  base = `/api/projects/${(await lead.post('/api/projects').set(H).send({ name: 'Runs', key: 'RUNS' })).body.data.id}`;
  await post(lead, '/members', { email: 'run-tester@x.test' });
  cases = [];
  for (const [title, priority] of [['Login', 'P0'], ['Search', 'P1'], ['Help page', 'P3']]) {
    cases.push((await post(lead, '/testcases', { title, priority, steps: ['Open', 'Check'], expectedResult: `${title} works` })).body.data);
  }
});
after(() => prisma.$disconnect());

test('results of two runs are kept apart, and can be compared', async () => {
  const release = (await post(lead, '/releases', { name: '1.0' })).body.data;
  assert.equal((await post(lead, '/runs/preview', { mode: 'filter', priorities: ['P0', 'P1'] })).body.data.count, 2);
  const one = (await post(lead, '/runs', { name: 'Release 1.0', build: '100', releaseId: release.id, select: { mode: 'filter', priorities: ['P0', 'P1'] }, assigneeId: testerId })).body.data;
  assert.equal(one.code, 'RUNS-RUN-001');
  assert.equal((await get(lead, '/releases'))[0].status, 'TESTING');
  const [login, search] = (await get(tester, `/runs/${one.code}`)).items;
  assert.equal(login.assignee.name, 'Run Tester');
  assert.equal((await post(tester, `/runs/${one.id}/items/${login.id}/execute`, { status: 'FAILED', actualResult: 'Error 500' })).status, 201);
  assert.equal((await post(tester, `/runs/${one.id}/items/${search.id}/execute`, { status: 'PASSED' })).status, 201);
  assert.equal((await patch(lead, `/runs/${one.id}`, { state: 'CLOSED' })).status, 200);
  assert.equal((await post(tester, `/runs/${one.id}/items/${login.id}/execute`, { status: 'PASSED' })).status, 409, 'a closed run cannot change');

  const two = (await post(lead, '/runs', { name: 'Release 1.1', build: '110', select: { mode: 'run', fromRunId: one.id } })).body.data;
  const again = (await get(lead, `/runs/${two.id}`)).items;
  await post(lead, `/runs/${two.id}/items/${again[0].id}/execute`, { status: 'PASSED' });
  await post(lead, `/runs/${two.id}/items/${again[1].id}/execute`, { status: 'FAILED', actualResult: 'No results' });
  assert.deepEqual([(await get(lead, `/runs/${one.id}`)).counts.FAILED, (await get(lead, `/runs/${two.id}`)).counts.PASSED], [1, 1]);
  const diff = await get(lead, `/runs/${two.id}/compare/${one.id}`);
  assert.deepEqual([diff.fixed.map((r) => r.title), diff.newFailures.map((r) => r.title)], [['Login'], ['Search']]);
});

test('a result keeps the steps, build and environment that were tested', async () => {
  await patch(lead, `/testcases/${cases[0].id}`, { steps: ['Something new'], expectedResult: 'Different' });
  const tc = await get(lead, `/testcases/${cases[0].code}`);
  assert.equal(tc.version, 2);
  assert.deepEqual([tc.executions[0].snapshot.steps, tc.executions[0].caseVersion, tc.executions[0].build], [['Open', 'Check'], 1, '110']);
  assert.equal((await patch(lead, `/testcases/${cases[0].id}`, { title: 'Login page' })).body.data.version, 2, 'a new title is not a new version');
  // Passing a test passes the steps nobody marked.
  const run = (await post(lead, `/testcases/${cases[1].id}/execute`, { status: 'PASSED', build: '111' })).body.data;
  assert.deepEqual([run.stepResults, run.build, run.environment], [['PASSED', 'PASSED'], '111', 'QA']);
});

test('deleting archives: history stays, and only the creator can delete for good', async () => {
  const id = cases[2].id;
  await post(lead, `/testcases/${id}/execute`, { status: 'PASSED' });
  assert.equal((await tester.delete(`${base}/testcases/${id}`).set(H)).status, 200);
  assert.ok(!(await get(lead, '/testcases')).items.some((t) => t.id === id));
  assert.equal((await get(lead, '/testcases?archived=1')).items[0].id, id);
  assert.equal((await get(lead, `/testcases/${id}`)).executions.length, 1);
  assert.equal((await post(lead, `/testcases/${id}/execute`, { status: 'PASSED' })).status, 409);
  assert.equal((await tester.delete(`${base}/testcases/${id}?permanent=1`).set(H)).status, 403);
  assert.equal((await post(tester, `/testcases/${id}/restore`)).status, 200);
  assert.equal((await lead.delete(`${base}/testcases/${id}?permanent=1`).set(H)).status, 409, 'must be archived first');
  await lead.delete(`${base}/testcases/${id}`).set(H);
  assert.equal((await lead.delete(`${base}/testcases/${id}?permanent=1`).set(H)).status, 200);
});

test('bugs can be edited and closed with a reason', async () => {
  const original = (await post(tester, '/bugs', { title: 'Login fails' })).body.data;
  const copy = (await post(tester, '/bugs', { title: 'Login fials', severity: 'LOW' })).body.data;
  assert.equal((await patch(tester, `/bugs/${copy.id}`, { title: 'Login fails again', severity: 'HIGH' })).body.data.severity, 'HIGH');
  assert.equal((await patch(tester, `/bugs/${copy.id}`, { resolution: 'DUPLICATE' })).status, 400);
  assert.equal((await patch(tester, `/bugs/${copy.id}`, { resolution: 'DUPLICATE', duplicateOf: copy.code })).status, 400, 'not a duplicate of itself');
  const closed = (await patch(tester, `/bugs/${copy.id}`, { resolution: 'DUPLICATE', duplicateOf: original.code })).body.data;
  assert.deepEqual([closed.status, closed.resolution, closed.duplicateOf.code], ['CLOSED', 'DUPLICATE', original.code]);
  const back = (await patch(tester, `/bugs/${copy.id}`, { status: 'REOPENED' })).body.data;
  assert.deepEqual([back.resolution, back.duplicateOf], [null, null]);
  assert.equal((await patch(tester, `/bugs/${original.id}`, { status: 'CLOSED' })).status, 409, 'closing as fixed still needs the full path');
});

test('retest loop: a new pass verifies a fixed bug, a new failure reopens it', async () => {
  const id = cases[1].id;
  const failure = (await post(tester, `/testcases/${id}/execute`, { status: 'FAILED', actualResult: 'Empty list' })).body.data;
  const bug = (await post(tester, '/bugs', { title: 'Search is empty', testCaseId: id, executionId: failure.id, assigneeId: testerId })).body.data;
  const early = (await post(tester, `/testcases/${id}/execute`, { status: 'PASSED' })).body.data;
  assert.deepEqual(early.openBugs.map((b) => b.code), [bug.code]);
  assert.equal((await post(tester, `/bugs/${bug.id}/retest`, { executionId: early.id })).status, 409, 'not fixed yet');
  for (const status of ['IN_PROGRESS', 'FIXED']) await patch(tester, `/bugs/${bug.id}`, { status });
  const bad = (await post(tester, `/testcases/${id}/execute`, { status: 'FAILED', actualResult: 'Still empty' })).body.data;
  assert.equal((await post(tester, `/bugs/${bug.id}/retest`, { executionId: bad.id })).body.data.status, 'REOPENED');
  for (const status of ['IN_PROGRESS', 'FIXED']) await patch(tester, `/bugs/${bug.id}`, { status });
  const good = (await post(tester, `/testcases/${id}/execute`, { status: 'PASSED', build: '112' })).body.data;
  const done = (await post(tester, `/bugs/${bug.id}/retest`, { executionId: good.id })).body.data;
  assert.equal(done.status, 'VERIFIED');
  assert.match(done.comments.at(-1).body, /Retest passed: RUNS-TC-002, build 112/);
});

test('import accepts rows matched in the browser, checks them first, and saving warns about bad links and twins', async () => {
  const rows = [{ row: 2, title: 'Imported one', expectedResult: 'ok', steps: ['a'] }];
  assert.equal((await post(lead, '/testcases/import', { rows, dryRun: true })).body.data.valid, 1);
  assert.equal((await get(lead, '/testcases?search=Imported')).total, 0);
  assert.equal((await post(lead, '/testcases/import', { rows })).body.data.imported, 1);
  assert.match((await post(lead, '/testcases/import', { rows: [{ row: 9, title: 'x', expectedResult: 'ok' }] })).body.message, /Row 9/);
  const { warnings } = (await post(lead, '/testcases', { title: 'imported ONE', expectedResult: 'ok', requirementRef: 'RUNS-REQ-999' })).body.data;
  assert.equal(warnings.length, 2);
});

test('members cannot change project settings, and never see site admins or roles', async () => {
  assert.equal((await tester.patch(base).set(H).send({ name: 'Mine now' })).status, 403);
  const admin = await prisma.user.create({ data: { name: 'Site Admin', email: 'run-admin@x.test', role: 'ADMIN', passwordHash: 'x' } });
  await prisma.projectMember.create({ data: { projectId: base.split('/').pop(), userId: admin.id } });
  const { members } = await get(tester, '');
  assert.deepEqual(members.map((m) => m.name).sort(), ['Run Lead', 'Run Tester']);
  assert.ok(members.every((m) => m.role === undefined));
});

test('a run stays inside its own project', async () => {
  const other = `/api/projects/${(await lead.post('/api/projects').set(H).send({ name: 'Other', key: 'RUNO' })).body.data.id}`;
  const run = (await get(lead, '/runs'))[0];
  assert.equal((await lead.get(`${other}/runs/${run.id}`)).status, 404);
  assert.equal((await lead.post(`${other}/runs`).set(H).send({ name: 'Steal', select: { mode: 'ids', ids: [cases[0].id] } })).status, 400);
});
