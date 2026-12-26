import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { evaluate, summarize, vusAt } from '../src/performance/stats.js';
import { k6Binary, k6Script } from '../src/performance/k6.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
let server, base, demo;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  demo = `http://127.0.0.1:${server.address().port}`;
  process.env.DEMO_BASE_URL = `${demo}/demo/`;
  await qa.post('/api/auth/register').set(H).send({ name: 'Perf QA', email: 'perf@x.test', password: 'Passw0rd!' });
  base = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Perf', key: 'PERF' })).body.data.id}/performance`;
});
after(async () => { server.close(); delete process.env.DEMO_BASE_URL; await prisma.$disconnect(); });

const config = (extra = {}) => ({ name: 'Products API', url: `${demo}/demo/api/products`, stages: [{ durationSec: 3, target: 4 }], thresholds: { p95Ms: 2000, errorRatePct: 1 }, ...extra });
const runAndWait = async (body) => {
  const started = await qa.post(`${base}/run`).set(H).send(body);
  assert.equal(started.status, 201, JSON.stringify(started.body));
  for (let i = 0; i < 60; i += 1) {
    const run = (await qa.get(`${base}/runs/${started.body.data.id}`)).body.data;
    if (!['QUEUED', 'RUNNING'].includes(run.state)) return run;
    await sleep(1000);
  }
  throw new Error('performance run did not finish');
};

test('ramp-up maths, statistics and thresholds', () => {
  const stages = [{ durationSec: 10, target: 10 }, { durationSec: 10, target: 10 }, { durationSec: 5, target: 0 }];
  assert.deepEqual([vusAt(stages, 0), vusAt(stages, 5), vusAt(stages, 15), vusAt(stages, 22.5), vusAt(stages, 30)], [0, 5, 10, 5, 0]);
  const s = summarize({ latencies: Array.from({ length: 100 }, (_, i) => i + 1), total: 100, failed: 2, bytes: 2048, durationSec: 10, maxVus: 5, statusCodes: {} });
  assert.deepEqual([s.p95Ms, s.p99Ms, s.medMs, s.rps, s.errorRatePct], [95, 99, 50, 10, 2]);
  assert.equal(evaluate(s, { p95Ms: 100, errorRatePct: 5 }).passed, true);
  assert.deepEqual(evaluate(s, { p95Ms: 90 }).checks[0], { name: 'p95 response time', limit: '< 90 ms', actual: '95 ms', passed: false });
});

test('k6 script generation', () => {
  const script = k6Script({ ...config(), method: 'POST', body: '{"a":1}', thinkTimeMs: 500, headers: [{ key: 'x-env', value: 'qa' }] });
  assert.match(script, /stages: \[\s*\{\s*"duration": "3s",\s*"target": 4/);
  assert.match(script, /http_req_duration":\["p\(95\)<2000"\]/);
  assert.match(script, /http\.request\("POST", ".*\/demo\/api\/products", "\{\\"a\\":1\}"/);
  assert.match(script, /sleep\(0\.5\)/);
});

test('built-in engine: real load against the Demo Shop API', async () => {
  const run = await runAndWait(config({ engine: 'builtin' }));
  assert.equal(run.state, 'PASSED', run.error);
  assert.equal(run.engine, 'builtin');
  assert.ok(run.summary.totalRequests > 20);
  assert.equal(run.summary.failedRequests, 0);
  assert.equal(run.timeline.length, 3);
  assert.ok(run.summary.p95Ms >= run.summary.medMs);
  assert.deepEqual(run.summary.statusCodes, { 200: run.summary.totalRequests });
});

test('thresholds can fail a run', async () => {
  const run = await runAndWait(config({ name: 'Slow endpoint', url: `${demo}/demo/api/slow`, engine: 'builtin', thresholds: { p95Ms: 100 } }));
  assert.equal(run.state, 'FAILED');
  assert.equal(run.checks[0].passed, false);
});

test('k6 engine (runs only where k6 is installed)', { skip: !k6Binary() && 'k6 is not installed' }, async () => {
  const run = await runAndWait(config({ name: 'k6 run', engine: 'auto' }));
  assert.equal(run.engine, 'k6');
  assert.equal(run.state, 'PASSED', run.error);
  assert.ok(run.summary.totalRequests > 10);
  assert.ok(run.timeline.some((t) => t.requests > 0));
});

test('targets and limits are enforced', async () => {
  assert.equal((await qa.post(`${base}/run`).set(H).send(config({ url: 'https://example.com/' }))).status, 403);
  assert.equal((await qa.post(`${base}/run`).set(H).send(config({ stages: [{ durationSec: 5, target: 51 }] }))).status, 400);
  assert.equal((await qa.post(`${base}/run`).set(H).send(config({ stages: [{ durationSec: 121, target: 1 }] }))).status, 400);
  const saved = await qa.post(`${base}/tests`).set(H).send(config());
  assert.equal(saved.status, 201);
  assert.equal((await qa.post(`${base}/tests`).set(H).send(config({ thinkTimeMs: 100 }))).status, 200); // same name updates
  const script = await qa.post(`${base}/k6-script`).set(H).send(config());
  assert.match(script.headers['content-disposition'], /products-api\.k6\.js/);
});
