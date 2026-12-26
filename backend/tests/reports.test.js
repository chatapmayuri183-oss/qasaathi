import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
let base;
after(() => prisma.$disconnect());

test('report numbers match the data', async () => {
  await qa.post('/api/auth/register').set(H).send({ name: 'Rep QA', email: 'rep@x.test', password: 'Passw0rd!' });
  base = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Reports', key: 'REPO' })).body.data.id}`;
  const mk = async (title, module) => (await qa.post(`${base}/testcases`).set(H).send({ title, module, expectedResult: 'ok' })).body.data;
  const a = await mk('Login ok', 'Login'); const b = await mk('Login bad', 'Login'); const c = await mk('Pay ok', 'Payments'); await mk('Not run yet', 'Payments');
  const run = (t, status) => qa.post(`${base}/testcases/${t.id}/execute`).set(H).send({ status, actualResult: status === 'FAILED' ? 'x' : '' });
  await run(a, 'PASSED'); await run(b, 'FAILED'); await run(b, 'FAILED'); await run(c, 'PASSED');
  await qa.post(`${base}/bugs`).set(H).send({ title: 'Login crash', severity: 'CRITICAL', module: 'Login' });
  await qa.post(`${base}/bugs`).set(H).send({ title: 'Typo on pay page', severity: 'LOW', module: 'Payments' });
  await qa.post(`${base}/requirements`).set(H).send({ title: 'Uncovered requirement' });

  const r = (await qa.get(`${base}/reports?days=30`)).body.data;
  assert.equal(r.execution.totalCases, 4);
  assert.equal(r.execution.executed, 3);
  assert.equal(r.execution.executionPercent, 75);
  assert.equal(r.execution.passRate, 66.7);
  assert.equal(r.execution.runsInRange, 4);
  assert.equal(r.execution.trend.at(-1).FAILED, 2);
  assert.deepEqual(r.execution.topFailing[0], { code: b.code, title: 'Login bad', module: 'Login', failures: 2, status: 'FAILED' });
  assert.deepEqual(r.execution.byModule.find((m) => m.module === 'Login'), { module: 'Login', total: 2, PASSED: 1, FAILED: 1, BLOCKED: 0, NOT_RUN: 0, SKIPPED: 0, bugs: 1 });
  assert.equal(r.defects.open, 2);
  assert.deepEqual(r.defects.bySeverityOpen, { CRITICAL: 1, LOW: 1 });
  assert.equal(r.defects.defectDensity[0].perTenTests, 5);
  assert.deepEqual([r.coverage.total, r.coverage.uncovered, r.coverage.uncoveredRequirements.length], [1, 1, 1]);

  const csv = await qa.get(`${base}/reports/export?type=executions&days=30`);
  assert.equal(csv.status, 200);
  assert.equal(csv.text.trim().split('\n').length, 5); // header + 4 runs
  assert.equal((await qa.get(`${base}/reports/export?type=nope`)).status, 400);
  assert.equal((await qa.get(`${base}/reports/export?type=defects`)).text.includes('Login crash'), true);
});
