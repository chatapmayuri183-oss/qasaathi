import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';

// Every documented endpoint must exist: calling it must not hit the "No route" 404.
test('OpenAPI spec is served and every documented path is a real route', async () => {
  const spec = (await request(app).get('/api/docs/openapi.json')).body;
  assert.equal(spec.openapi, '3.1.0');
  const ops = Object.entries(spec.paths).flatMap(([path, methods]) => Object.keys(methods).map((m) => [m, path]));
  assert.ok(ops.length > 100);
  for (const [method, path] of ops) {
    const url = `/api${path.replace(/\{\w+\}/g, 'x1')}`;
    const res = await request(app)[method](url).set('X-Requested-With', 'testpilot');
    assert.doesNotMatch(res.body?.message || '', /^No route for/, `${method.toUpperCase()} ${path} is documented but missing`);
  }
});

test('opening the API root redirects to the website', async () => {
  const res = await request(app).get('/');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, config.clientOrigin);
});
