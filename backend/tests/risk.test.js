// What to test first, environments of a project, progress of a release, defect leakage, and numbers that agree everywhere.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const DAY = 86_400_000;
const lead = request.agent(app); const outsider = request.agent(app);
let id; let base;
const send = (method, path, body = {}) => lead[method](`${base}${path}`).set(H).send(body);
const made = async (path, body) => (await send('post', path, body)).body.data;
const got = async (path) => (await lead.get(`${base}${path}`)).body.data;
const ship = async () => (await lead.get(`/api/dashboard/ship/${id}`)).body.data;
const project = async (agent, key) => (await agent.post('/api/projects').set(H).send({ name: `Project ${key}`, key })).body.data;
const caseFor = (title, requirementRef) => made('/testcases', { title, steps: ['Go'], expectedResult: 'ok', requirementRef });

before(async () => {
  for (const [a, name] of [[lead, 'Rina'], [outsider, 'Ovi']]) await a.post('/api/auth/register').set(H).send({ name, email: `${name.toLowerCase()}@risk.test`, password: 'Passw0rd!' });
  id = (await project(lead, 'RISK')).id;
  base = `/api/projects/${id}`;
});
after(() => prisma.$disconnect());

test('a project has its own list of environments, without doubles and always with the main one', async () => {
  const list = async (body) => (await send('patch', '', body)).body.data?.environments;
  assert.deepEqual((await got('')).environments, ['Dev', 'QA', 'Staging', 'Production']);
  assert.deepEqual(await list({ environments: 'qa, UAT,, Staging , uat' }), ['qa', 'UAT', 'Staging']);
  assert.deepEqual(await list({ environments: ['Live'], environment: 'UAT' }), ['Live', 'UAT']);
  assert.deepEqual(await list({ environment: 'Pilot' }), ['Live', 'UAT', 'Pilot'], 'a new main environment joins the list');
  assert.equal((await send('patch', '', { environments: Array.from({ length: 25 }, (_, i) => `E${i}`) })).status, 400);
  await list({ environments: 'QA, Staging', environment: 'QA' });
  assert.equal((await outsider.patch(base).set(H).send({ environments: 'X' })).status, 404);
});

test('what to test first follows the business risk and the open results', async () => {
  const req = (title, risk) => made('/requirements', { title, risk });
  const [pay, look, login, plain] = [await req('Pay by card', 'HIGH'), await req('Change the colours', 'LOW'), await req('Log in', 'HIGH'), await req('Search products')];
  assert.equal(plain.risk, 'MEDIUM');
  assert.equal((await send('post', '/requirements', { title: 'Wrong risk', risk: 'HUGE' })).status, 400);
  const first = async () => (await got('/requirements/test-first')).items.map((r) => r.code);
  assert.deepEqual(await first(), [pay.code, login.code, plain.code, look.code]);

  const tc = await caseFor('Log in works', login.code);
  const run = (status) => send('post', `/testcases/${tc.id}/execute`, { status, actualResult: 'seen' });
  await run('PASSED');
  assert.deepEqual(await first(), [pay.code, plain.code, look.code], 'a passing requirement is not waiting');
  await made('/bugs', { title: 'Login is slow', testCaseId: tc.id });
  const again = (await got('/requirements/test-first')).items.find((r) => r.code === login.code);
  assert.deepEqual([again.reasons, again.testCaseIds], [['1 open bug'], [tc.id]]);
  await run('FAILED');
  assert.deepEqual((await first())[0], login.code, 'a failing test with an open bug comes before a missing test');
  assert.ok((await ship()).risks.some((r) => r.includes('without a test (1 with a high business risk)')));

  assert.equal((await got('/requirements?risk=HIGH')).length, 2);
  await send('post', '/requirements/import', { csv: 'title,risk\nImported one,high' });
  assert.equal((await got('/requirements?search=Imported'))[0].risk, 'HIGH');
  assert.match((await lead.get(`${base}/requirements/rtm/export`)).text, /requirement,title,priority,risk/);
  assert.equal((await outsider.get(`${base}/requirements/test-first`)).status, 404);
});

test('the progress of a release ends with the same numbers as the release page', async () => {
  const cases = []; for (const t of ['Cart adds', 'Cart removes', 'Cart totals']) cases.push(await caseFor(t));
  const release = await made('/releases', { name: '5.0', targetDate: new Date(Date.now() + DAY).toISOString() });
  const progress = () => got(`/releases/${release.id}/progress`);
  assert.deepEqual((await progress()).days, []);
  const round = async (name) => { const r = await made('/runs', { name, releaseId: release.id, select: { mode: 'ids', ids: cases.map((c) => c.id) } }); return got(`/runs/${r.id}`); };
  const record = async (run, code, status, daysAgo) => {
    const done = await made(`/runs/${run.id}/items/${run.items.find((i) => i.code === code).id}/execute`, { status, actualResult: 'seen' });
    await prisma.testExecution.update({ where: { id: done.id }, data: { executedAt: new Date(Date.now() - daysAgo * DAY) } });
  };
  const one = await round('Round one');
  await prisma.testRun.update({ where: { id: one.id }, data: { createdAt: new Date(Date.now() - 3 * DAY) } });
  await record(one, cases[0].code, 'FAILED', 3);
  await record(one, cases[1].code, 'PASSED', 1);
  const two = await round('Round two');
  await record(two, cases[0].code, 'PASSED', 0);

  const p = await progress();
  const short = (d) => [d.PASSED, d.FAILED, d.NOT_RUN];
  assert.deepEqual(p.days.map(short), [[0, 1, 2], [0, 1, 2], [1, 1, 1], [2, 0, 1]], 'a day without results repeats the day before');
  const now = await got(`/releases/${release.id}`);
  const { date, ...last } = p.days.at(-1);
  assert.deepEqual(last, now.counts);
  assert.equal(date, new Date().toISOString().slice(0, 10));
  assert.deepEqual([p.left, p.perDay, p.late], [1, 1, false]);
  await send('patch', `/releases/${release.id}`, { targetDate: new Date(Date.now() - 2 * DAY).toISOString() });
  assert.deepEqual([(await progress()).perDay, (await progress()).late], [null, true]);
  assert.equal((await outsider.get(`${base}/releases/${release.id}/progress`)).status, 404);

  const { reasons } = await ship();
  assert.deepEqual(reasons.find((r) => r.key === 'executed'), { key: 'executed', needed: 'Every test has a result', now: '67%', detail: '2 of 3' });
});

test('defect leakage counts real bugs only, and results are compared by environment', async () => {
  const before = (await got('/reports')).defects.leakage;
  assert.deepEqual(before, { customer: 0, total: 1, percent: 0 });
  await made('/bugs', { title: 'Paid twice', foundBy: 'CUSTOMER' });
  const copy = await made('/bugs', { title: 'Paid twice again', foundBy: 'CUSTOMER' });
  await prisma.bug.update({ where: { id: copy.id }, data: { status: 'CLOSED', resolution: 'DUPLICATE' } });
  const { defects, execution } = await got('/reports');
  assert.deepEqual(defects.leakage, { customer: 1, total: 2, percent: 50 });
  assert.equal(defects.missed.total, 1);
  const tc = await caseFor('Opens on staging');
  await send('post', `/testcases/${tc.id}/execute`, { status: 'PASSED', environment: 'Staging' });
  const rows = (await got('/reports')).execution.byEnvironment;
  assert.deepEqual(rows.map((r) => [r.environment, r.total, r.passRate]), [['QA', execution.runsInRange, 60], ['Staging', 1, 100]]);
});

// The user saw 150 test cases in one place and 12 in another: one was all projects, the other one release.
test('every page counts the same test cases and bugs of one project', async () => {
  const mine = await project(lead, 'RISKA');
  await project(lead, 'RISKB').then((p) => lead.post(`/api/projects/${p.id}/testcases`).set(H).send({ title: 'In another project', steps: ['Go'], expectedResult: 'ok' }));
  const at = `/api/projects/${mine.id}`;
  const cases = []; for (const t of ['One', 'Two', 'Three', 'Four']) cases.push((await lead.post(`${at}/testcases`).set(H).send({ title: `Case ${t}`, steps: ['Go'], expectedResult: 'ok' })).body.data);
  for (const [i, status] of [[0, 'PASSED'], [1, 'PASSED'], [2, 'FAILED']]) await lead.post(`${at}/testcases/${cases[i].id}/execute`).set(H).send({ status, actualResult: 'seen' });
  await lead.post(`${at}/bugs`).set(H).send({ title: 'Broken thing' });
  const data = async (path) => (await lead.get(path)).body.data;
  const [dash, all, safe, report, page, card] = await Promise.all([data(`/api/dashboard?projectId=${mine.id}`), data('/api/dashboard'), data(`/api/dashboard/ship/${mine.id}`), data(`${at}/reports`), data(`${at}/overview`), data('/api/projects').then((l) => l.find((p) => p.id === mine.id))]);
  const want = { PASSED: 2, FAILED: 1, NOT_RUN: 1 };
  assert.deepEqual([dash.totals.testCases, dash.totals.passed, dash.totals.failed, dash.totals.notRun, dash.totals.openBugs], [4, 2, 1, 1, 1]);
  for (const s of [dash.statuses, report.execution.statusNow, page.testCases.statuses, card.statuses]) assert.deepEqual({ ...s }, want);
  assert.deepEqual([safe.total, report.execution.totalCases, page.testCases.total, page.bugs.open, card.openBugs, report.defects.open], [4, 4, 4, 1, 1, 1]);
  assert.ok(all.totals.testCases > 4, 'all projects together is another number, so the page says which one it shows');
});
