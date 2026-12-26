import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { TYPES, boundaries, generateRows } from '../src/testdata/generators.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
after(() => prisma.$disconnect());

test('every field type generates valid values, and invalid ones where defined', () => {
  const fields = Object.keys(TYPES).map((type) => ({ name: type, type, variant: 'valid', options: type === 'oneOf' ? { values: 'Gold, Silver' } : {} }));
  for (const locale of ['en_IN', 'en_US', 'en_GB']) {
    const [row] = generateRows({ fields, count: 1, locale, seed: 7 });
    for (const { name } of fields) assert.notEqual(row[name], undefined, `${locale} ${name}`);
    assert.match(row.email, /@(example\.(com|org|net)|test\.example)$/);
    assert.ok(['Gold', 'Silver'].includes(row.oneOf));
    assert.equal(row.expected, undefined);
  }
  const [inRow] = generateRows({ fields: [{ name: 'phone', type: 'phone', variant: 'valid' }], count: 1, locale: 'en_IN', seed: 1 });
  assert.match(inRow.phone, /^\+91 [6-9]\d{4} \d{5}$/);
  const [card] = generateRows({ fields: [{ name: 'card', type: 'cardNumber', variant: 'valid' }], count: 1, seed: 3 });
  assert.ok(['4111111111111111', '4012888888881881', '5555555555554444', '5105105105105100', '378282246310005', '6011111111111117'].includes(card.card));
});

test('same seed gives the same data; invalid and mixed rows are labelled', () => {
  const fields = [{ name: 'email', type: 'email', variant: 'mixed' }, { name: 'age', type: 'integer', variant: 'valid', options: { min: 18, max: 60 } }];
  const a = generateRows({ fields, count: 50, seed: 42 });
  assert.deepEqual(a, generateRows({ fields, count: 50, seed: 42 }));
  assert.ok(a.some((r) => r.expected === 'invalid') && a.some((r) => r.expected === 'valid'));
  assert.ok(a.filter((r) => r.expected === 'invalid').every((r) => r.invalidReason.startsWith('email: ')));
  assert.ok(a.every((r) => r.age >= 18 && r.age <= 60));
  const bad = generateRows({ fields: [{ name: 'email', type: 'email', variant: 'invalid' }], count: 20, seed: 1 });
  assert.ok(bad.every((r) => r.expected === 'invalid'));
});

test('boundary value analysis', () => {
  assert.deepEqual(boundaries({ kind: 'number', min: 18, max: 60 }).map((b) => [b.value, b.expected]),
    [[17, 'invalid'], [18, 'valid'], [19, 'valid'], [39, 'valid'], [59, 'valid'], [60, 'valid'], [61, 'invalid']]);
  assert.deepEqual(boundaries({ kind: 'number', min: 0.5, max: 1, step: 0.01 }).map((b) => b.value), [0.49, 0.5, 0.51, 0.75, 0.99, 1, 1.01]);
  const len = boundaries({ kind: 'length', min: 8, max: 16 });
  assert.deepEqual(len.map((b) => b.length), [0, 7, 8, 9, 12, 15, 16, 17]);
  assert.equal(len.find((b) => b.length === 8).value, 'aaaaaaaa');
  assert.deepEqual(boundaries({ kind: 'number', min: 5, max: 5 }).map((b) => b.value), [4, 5, 6]);
});

test('API: generate, validate, save (rows regenerated from seed), load, delete', async () => {
  await qa.post('/api/auth/register').set(H).send({ name: 'Data QA', email: 'data@x.test', password: 'Passw0rd!' });
  const base = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Data', key: 'DATA' })).body.data.id}/test-data`;
  const fields = [{ name: 'Full name', type: 'fullName' }, { name: 'email', type: 'email', variant: 'mixed' }];
  assert.ok((await qa.get(`${base}/types`)).body.data.types.length > 25);
  const gen = await qa.post(`${base}/generate`).set(H).send({ fields, count: 25 });
  assert.equal(gen.body.data.rows.length, 25);
  assert.equal((await qa.post(`${base}/generate`).set(H).send({ fields: [{ name: 'a', type: 'nope' }], count: 1 })).status, 400);
  assert.equal((await qa.post(`${base}/generate`).set(H).send({ fields: [{ name: 'a', type: 'email' }, { name: 'A', type: 'email' }], count: 1 })).status, 400);
  assert.equal((await qa.post(`${base}/generate`).set(H).send({ fields, count: 1001 })).status, 400);
  const saved = await qa.post(`${base}`).set(H).send({ name: 'Signup users', fields, count: 25, seed: gen.body.data.seed });
  assert.equal(saved.status, 201);
  assert.deepEqual(saved.body.data.rows, gen.body.data.rows);
  const list = (await qa.get(base)).body.data;
  assert.equal(list[0].rows, undefined); // list stays light
  assert.equal((await qa.get(`${base}/${list[0].id}`)).body.data.rows.length, 25);
  assert.equal((await qa.post(`${base}/boundaries`).set(H).send({ kind: 'number', min: 10, max: 1 })).status, 400);
  assert.equal((await qa.delete(`${base}/${list[0].id}`).set(H)).status, 200);
  assert.equal((await qa.delete(`${base}/${list[0].id}`).set(H)).status, 404);
});
