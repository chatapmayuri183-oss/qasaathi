import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
let server, target, base;

before(async () => {
  // A tiny fake API: POST /login returns a token; GET /me echoes the Authorization header.
  server = http.createServer((req, res) => {
    res.writeHead(req.url === '/fail' ? 500 : 200, { 'content-type': 'application/json' });
    if (req.url === '/login') return res.end(JSON.stringify({ data: { token: 'tok-from-login' } }));
    res.end(JSON.stringify({ auth: req.headers.authorization || null, path: req.url }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  target = `127.0.0.1:${server.address().port}`;
  config.allowedPrivateHosts.push(target);
  await qa.post('/api/auth/register').set(H).send({ name: 'Api QA', email: 'api@x.test', password: 'Passw0rd!' });
  base = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Api', key: 'APIX' })).body.data.id}/api-tests`;
});
after(async () => { server.close(); await prisma.$disconnect(); });

test('environments: secrets are encrypted, never returned, and kept when left blank', async () => {
  const env = await qa.post(`${base}/environments`).set(H).send({ name: 'QA', variables: [
    { key: 'baseUrl', value: `http://${target}` }, { key: 'token', value: 'super-secret-token', secret: true },
  ] });
  assert.equal(env.status, 201);
  assert.deepEqual(env.body.data.variables[1], { key: 'token', value: '', secret: true, hasValue: true });
  const stored = await prisma.apiEnvironment.findUnique({ where: { id: env.body.data.id } });
  assert.doesNotMatch(JSON.stringify(stored.variables), /super-secret-token/);
  assert.equal((await qa.get(`${base}/environments`)).text.includes('super-secret-token'), false);
  await qa.put(`${base}/environments/${env.body.data.id}`).set(H).send({ name: 'QA', variables: [
    { key: 'baseUrl', value: `http://${target}` }, { key: 'token', value: '', secret: true }, { key: 'userId', value: '42' },
  ] });
  assert.equal((await qa.post(`${base}/environments`).set(H).send({ name: 'QA', variables: [] })).status, 409);
  assert.equal((await qa.post(`${base}/environments`).set(H).send({ name: 'Dup', variables: [{ key: 'a', value: '1' }, { key: 'a', value: '2' }] })).status, 400);
});

test('send: {{variables}} are substituted, secrets are redacted from history, unknown ones reported', async () => {
  const [env] = (await qa.get(`${base}/environments`)).body.data;
  const res = await qa.post(`${base}/send`).set(H).send({
    environmentId: env.id, method: 'GET', url: '{{baseUrl}}/users/{{userId}}?key={{token}}',
    auth: { type: 'bearer', token: '{{token}}' },
    assertions: [{ type: 'json', path: 'auth', expected: 'Bearer {{token}}' }],
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.checks[0].passed, true); // the kept secret was used
  assert.match(res.body.data.requestUrl, /\/users\/42\?key=\*\*\*/);
  assert.doesNotMatch((await qa.get(`${base}/history`)).text, /super-secret-token/);
  const missing = await qa.post(`${base}/send`).set(H).send({ environmentId: env.id, method: 'GET', url: '{{baseUrl}}/x/{{nope}}' });
  assert.deepEqual(missing.body.data.unresolved, ['nope']);
  assert.equal((await qa.post(`${base}/send`).set(H).send({ method: 'GET', url: '{{baseUrl}}/x' })).status, 400);
});

test('collection runner: login token flows into the next request; stop on failure', async () => {
  const save = (body) => qa.post(`${base}/saved`).set(H).send({ collection: 'Auth flow', ...body });
  await save({ name: 'Login', method: 'POST', url: '{{baseUrl}}/login', body: '{"u":"a"}', extract: [{ variable: 'authToken', path: 'data.token' }],
    assertions: [{ type: 'status', expected: '200' }] });
  const me = await save({ name: 'Me', method: 'GET', url: '{{baseUrl}}/me', headers: [{ key: 'Authorization', value: 'Bearer {{authToken}}' }],
    assertions: [{ type: 'json', path: 'auth', expected: 'Bearer tok-from-login' }] });
  assert.equal(me.body.data.headers[0].value, 'Bearer {{authToken}}'); // references are kept, unlike real secrets
  const [env] = (await qa.get(`${base}/environments`)).body.data;

  const run = await qa.post(`${base}/run-collection`).set(H).send({ collection: 'Auth flow', environmentId: env.id });
  assert.equal(run.status, 201);
  assert.deepEqual([run.body.data.total, run.body.data.passed, run.body.data.environment], [2, 2, 'QA']);
  assert.deepEqual(run.body.data.results[0].extracted, ['authToken']);

  await save({ name: 'Broken', method: 'GET', url: '{{baseUrl}}/fail' });
  await save({ name: 'After broken', method: 'GET', url: '{{baseUrl}}/me' });
  const stopped = await qa.post(`${base}/run-collection`).set(H).send({ collection: 'Auth flow', environmentId: env.id, stopOnFailure: true });
  assert.deepEqual([stopped.body.data.total, stopped.body.data.passed], [3, 2]);
  assert.equal((await qa.get(`${base}/runs`)).body.data.length, 2);
  assert.equal((await qa.post(`${base}/run-collection`).set(H).send({ collection: 'Empty' })).status, 404);
});
