import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { checkScript } from '../src/automation/guard.js';

const H = { 'X-Requested-With': 'testpilot' };
const eng = request.agent(app);
let server, base;

before(async () => {
  server = app.listen(0, '127.0.0.1'); // serves the Demo Shop for the browser
  await new Promise((r) => server.once('listening', r));
  process.env.DEMO_BASE_URL = `http://127.0.0.1:${server.address().port}/demo/`;
  await eng.post('/api/auth/register').set(H).send({ name: 'Auto Eng', email: 'auto@x.test', password: 'Passw0rd!' });
  await prisma.user.update({ where: { email: 'auto@x.test' }, data: { role: 'AUTOMATION_ENGINEER' } });
  base = `/api/projects/${(await eng.post('/api/projects').set(H).send({ name: 'Auto', key: 'AUTO' })).body.data.id}/automation`;
});
after(async () => { server.close(); delete process.env.DEMO_BASE_URL; await prisma.$disconnect(); });

const runAndWait = async (scriptId) => {
  const started = await eng.post(`${base}/scripts/${scriptId}/run`).set(H);
  assert.equal(started.status, 201, JSON.stringify(started.body));
  for (let i = 0; i < 120; i += 1) {
    const run = (await eng.get(`${base}/runs/${started.body.data.id}`)).body.data;
    if (!['QUEUED', 'RUNNING'].includes(run.state)) return run;
    await sleep(1000);
  }
  throw new Error('run did not finish');
};

test('script guard', () => {
  assert.deepEqual(checkScript("import { test, expect } from '@playwright/test';\ntest('x', async ({ page }) => {});"), []);
  assert.ok(checkScript("import fs from 'fs';\nimport { test } from '@playwright/test'; test('x', () => {})").some((p) => p.includes("'fs'")));
  assert.ok(checkScript("import { test } from '@playwright/test'; test('x', () => { process.env.DATABASE_URL })").includes('process.* is not allowed'));
  assert.ok(checkScript("import { test } from '@playwright/test'; test('x', async () => { await import('node:child_process') })").length >= 2);
  assert.ok(checkScript("import { test } from '@playwright/test'; const r = require('fs'); test('x', () => {})").includes('require() is not allowed'));
});

test('examples run in the worker: passing run stores screenshots and the HTML report', async () => {
  assert.equal((await eng.post(`${base}/scripts/examples`).set(H)).body.data.added, 7);
  assert.equal((await eng.post(`${base}/scripts/examples`).set(H)).body.data.added, 0);
  const scripts = (await eng.get(`${base}/scripts`)).body.data;
  const run = await runAndWait(scripts.find((s) => s.name === 'Login – negative cases (data-driven)').id);
  assert.equal(run.state, 'PASSED', run.logs);
  assert.equal(run.passed, 4);
  assert.ok(run.artifacts.some((a) => a.kind === 'screenshot'));
  const report = run.artifacts.find((a) => a.kind === 'report');
  const binary = (res, cb) => { const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => cb(null, Buffer.concat(parts))); };
  const zip = await eng.get(`${base}/runs/${run.id}/artifacts/${report.id}`).buffer(true).parse(binary);
  assert.equal(zip.headers['content-type'], 'application/zip');
  assert.equal(Buffer.from(zip.body).subarray(0, 2).toString(), 'PK');
});

test('failing run records the error and a trace', async () => {
  const scripts = (await eng.get(`${base}/scripts`)).body.data;
  const run = await runAndWait(scripts.find((s) => s.name.startsWith('Example – a failing test')).id);
  assert.equal(run.state, 'FAILED');
  assert.match(run.tests[0].error, /Welcome back, Admin/);
  assert.ok(run.artifacts.some((a) => a.kind === 'trace'));
});

test('browsing outside approved hosts is blocked; unsafe scripts and the wrong role are refused', async () => {
  const outside = await eng.post(`${base}/scripts`).set(H).send({ name: 'Outside', code: `import { test, expect } from '@playwright/test';
test('cannot reach other sites', async ({ page }) => {
  const error = await page.goto('https://example.com/').then(() => null, (e) => e.message);
  expect(error).toContain('ERR_BLOCKED_BY_CLIENT');
});` });
  const run = await runAndWait(outside.body.data.id);
  assert.equal(run.state, 'PASSED', run.logs);
  assert.match(run.logs, /Blocked request to example\.com/);

  const unsafe = await eng.post(`${base}/scripts`).set(H).send({ name: 'Unsafe', code: "import { test } from '@playwright/test';\ntest('x', async () => { console.log(process.env); });" });
  assert.deepEqual(unsafe.body.data.problems, ['process.* is not allowed']);
  assert.equal((await eng.post(`${base}/scripts/${unsafe.body.data.id}/run`).set(H)).status, 400);

  const broken = await eng.post(`${base}/scripts`).set(H).send({ name: 'Syntax error', code: "import { test } from '@playwright/test';\ntest('x', async () => { const = ; });" });
  const err = await runAndWait(broken.body.data.id);
  assert.equal(err.state, 'ERROR');

  await prisma.user.update({ where: { email: 'auto@x.test' }, data: { role: 'QA_ENGINEER' } });
  assert.equal((await eng.post(`${base}/scripts/${outside.body.data.id}/run`).set(H)).status, 403);
  await prisma.user.update({ where: { email: 'auto@x.test' }, data: { role: 'AUTOMATION_ENGINEER' } });
  process.env.AUTOMATION_ENABLED = 'false';
  assert.equal((await eng.post(`${base}/scripts/${outside.body.data.id}/run`).set(H)).status, 403);
  delete process.env.AUTOMATION_ENABLED;
});
