// Two projects must never mix: data, IDs, suites, requirement links and data sets stay in their own project.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const owner = request.agent(app);
const outsider = request.agent(app);
let A; let B;

before(async () => {
  await owner.post('/api/auth/register').set(H).send({ name: 'Iso Owner', email: 'iso-owner@x.test', password: 'Passw0rd!' });
  await outsider.post('/api/auth/register').set(H).send({ name: 'Iso Outsider', email: 'iso-out@x.test', password: 'Passw0rd!' });
  A = `/api/projects/${(await owner.post('/api/projects').set(H).send({ name: 'Shop', key: 'ISOA' })).body.data.id}`;
  B = `/api/projects/${(await owner.post('/api/projects').set(H).send({ name: 'Bank', key: 'ISOB' })).body.data.id}`;
});
after(() => prisma.$disconnect());

test('test cases, IDs and lists stay inside their own project', async () => {
  const a = (await owner.post(`${A}/testcases`).set(H).send({ title: 'Shop login', expectedResult: 'ok' })).body.data;
  const b = (await owner.post(`${B}/testcases`).set(H).send({ title: 'Bank login', expectedResult: 'ok' })).body.data;
  assert.equal(a.code, 'ISOA-TC-001');
  assert.equal(b.code, 'ISOB-TC-001'); // each project numbers its own IDs

  const listA = (await owner.get(`${A}/testcases`)).body.data.items.map((t) => t.title);
  assert.deepEqual(listA, ['Shop login']);
  // A test case cannot be read, changed or deleted through the other project's address.
  assert.equal((await owner.get(`${A}/testcases/${b.id}`)).status, 404);
  assert.equal((await owner.patch(`${A}/testcases/${b.id}`).set(H).send({ title: 'Moved?' })).status, 404);
  assert.equal((await owner.delete(`${A}/testcases/${b.id}`).set(H)).status, 404);
});

test("a suite or requirement from another project is never linked", async () => {
  const suiteB = (await owner.post(`${B}/suites`).set(H).send({ name: 'Bank suite' })).body.data;
  const bad = await owner.post(`${A}/testcases`).set(H).send({ title: 'Wrong suite', expectedResult: 'ok', suiteId: suiteB.id });
  assert.equal(bad.status, 400);

  const reqB = (await owner.post(`${B}/requirements`).set(H).send({ title: 'Bank transfers' })).body.data;
  await owner.post(`${A}/testcases`).set(H).send({ title: 'Refers to B', expectedResult: 'ok', requirementRef: reqB.code });
  const linked = (await owner.get(`${B}/requirements/${reqB.id}`)).body.data.testCases || [];
  assert.equal(linked.length, 0, 'a test case in project A must not link to a requirement of project B');
});

test('saved test data sets belong to one project', async () => {
  const body = { name: 'Bank users', fields: [{ name: 'email', type: 'email', variant: 'valid', options: {} }], count: 3, seed: 7 };
  assert.equal((await owner.post(`${B}/test-data`).set(H).send(body)).status, 201);
  assert.equal((await owner.get(`${A}/test-data`)).body.data.length, 0);
  assert.equal((await owner.get(`${B}/test-data`)).body.data.length, 1);
});

test('people who are not members cannot see a project at all', async () => {
  assert.equal((await outsider.get(B)).status, 404);
  assert.equal((await outsider.get(`${B}/testcases`)).status, 404);
  assert.equal((await outsider.post(`${B}/testcases`).set(H).send({ title: 'Sneaky', expectedResult: 'x' })).status, 404);
  assert.deepEqual((await outsider.get('/api/projects')).body.data, []);
});
