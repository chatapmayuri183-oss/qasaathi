import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { analyzeHeaders } from '../src/security/headers.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
let site;
before(async () => {
  site = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html', 'x-powered-by': 'Express', 'set-cookie': 'sid=1; Path=/' });
    res.end('<h1>hi</h1>');
  }).listen(0, '127.0.0.1');
  await new Promise((r) => site.once('listening', r));
  config.allowedPrivateHosts.push(`127.0.0.1:${site.address().port}`);
  await qa.post('/api/auth/register').set(H).send({ name: 'Sec QA', email: 'sec@x.test', password: 'Passw0rd!' });
  await qa.post('/api/projects').set(H).send({ name: 'Sec', key: 'SECP' });
});
after(async () => { site.close(); await prisma.$disconnect(); });

test('header grading', () => {
  const strong = analyzeHeaders({
    'strict-transport-security': 'max-age=31536000; includeSubDomains', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()', 'cross-origin-opener-policy': 'same-origin',
    'set-cookie': ['sid=1; Secure; HttpOnly; SameSite=Lax'],
  }, 'https://good.example');
  assert.deepEqual([strong.grade, strong.score], ['A', 100]);
  const weak = analyzeHeaders({ 'x-powered-by': 'PHP/7.1', server: 'Apache/2.4.1', 'set-cookie': 'sid=1' }, 'https://weak.example');
  assert.equal(weak.grade, 'F');
  assert.equal(weak.checks.find((c) => c.id === 'cookie:sid').detail, 'Missing flags: Secure, HttpOnly, SameSite');
  assert.equal(analyzeHeaders({}, 'http://plain.example').checks.find((c) => c.id === 'hsts').status, 'info');
});

test('header check endpoint fetches through the SSRF-safe client', async () => {
  const res = await qa.post('/api/security/headers').set(H).send({ url: `http://127.0.0.1:${site.address().port}/` });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.checks.find((c) => c.id === 'leaks').status, 'warn');
  assert.equal((await qa.post('/api/security/headers').set(H).send({ url: 'http://10.0.0.1/' })).status, 403);
});

test('self-check: TestPilot passes its own security probes', async () => {
  const res = await qa.post('/api/security/self-check').set(H);
  assert.equal(res.status, 200);
  const failed = res.body.data.results.filter((r) => r.status === 'fail');
  assert.deepEqual(failed, []);
  assert.ok(res.body.data.passed >= 10);
  assert.equal(res.body.data.results.find((r) => r.id === 'rate-limit').status, 'skipped');
});

test('SQL injection sandbox: vulnerable vs safe', async () => {
  const login = (username, password, mode) => qa.post('/api/security/sandbox/sqli/login').set(H).send({ username, password, mode });
  const bypass = await login("admin' --", 'anything', 'vulnerable');
  assert.equal(bypass.body.data.loggedInAs, 'admin');
  assert.match(bypass.body.data.query, /username = 'admin' --'/);
  assert.equal((await login("admin' --", 'anything', 'safe')).body.data.loggedInAs, null);
  assert.equal((await login('alice', 'alice123', 'safe')).body.data.loggedInAs, 'alice');
  assert.match((await login("'", 'x', 'vulnerable')).body.data.error, /SQL error/);

  const search = (q, mode) => qa.post('/api/security/sandbox/sqli/search').set(H).send({ q, mode });
  const union = await search("' UNION SELECT username, password FROM users --", 'vulnerable');
  assert.ok(union.body.data.rows.some((r) => r.price === 'S3cr3t!Admin'));
  assert.deepEqual((await search("' UNION SELECT username, password FROM users --", 'safe')).body.data.rows, []);
  await login("x'; DROP TABLE users; --", 'x', 'vulnerable');
  assert.equal((await login('alice', 'alice123', 'safe')).body.data.loggedInAs, 'alice'); // fresh database every time
});

test('XSS sandbox page: raw, escaped, and blocked by CSP; always sandboxed', async () => {
  const payload = '<img src=x onerror="parent.postMessage(1,\'*\')">';
  const raw = await request(app).get('/api/sandbox/xss').query({ q: payload, mode: 'vulnerable' });
  assert.ok(raw.text.includes(payload));
  assert.match(raw.headers['content-security-policy'], /sandbox allow-scripts/);
  assert.match(raw.headers['content-security-policy'], /script-src 'unsafe-inline'/);
  const escaped = await request(app).get('/api/sandbox/xss').query({ q: payload, mode: 'escaped' });
  assert.ok(escaped.text.includes('&lt;img src=x'));
  const csp = await request(app).get('/api/sandbox/xss').query({ q: payload, mode: 'csp' });
  assert.ok(csp.text.includes(payload));
  assert.doesNotMatch(csp.headers['content-security-policy'], /script-src/);
});

test('rate-limit checker finds the sandbox limit; unapproved hosts are refused', async () => {
  const res = await qa.post('/api/security/rate-limit').set(H).send({ target: 'sandbox', count: 8 });
  assert.deepEqual([res.body.data.limited, res.body.data.firstLimitedAt, res.body.data.statuses], [true, 6, { 200: 5, 429: 3 }]);
  assert.ok(res.body.data.retryAfter);
  assert.equal((await qa.post('/api/security/rate-limit').set(H).send({ target: 'url', url: 'https://example.com/', count: 5 })).status, 403);
});
