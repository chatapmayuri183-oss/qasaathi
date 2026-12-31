// Gaps in the testing, "Check again" after a requirement changes, bugs that customers found, and where a requirement came from.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { startFakeAi } from './fakeAi.js';

const H = { 'X-Requested-With': 'testpilot' };
const lead = request.agent(app); const outsider = request.agent(app);
let base; let other; let ai;
const send = (method, path, body = {}) => lead[method](`${base}${path}`).set(H).send(body);
const made = async (path, body) => (await send('post', path, body)).body.data;
const got = async (path) => (await lead.get(`${base}${path}`)).body.data;
const check = async (body) => (await send('post', '/testing-points/check', body)).body.data?.points;

before(async () => {
  for (const [a, name] of [[lead, 'Gita'], [outsider, 'Omar']]) await a.post('/api/auth/register').set(H).send({ name, email: `${name.toLowerCase()}@gaps.test`, password: 'Passw0rd!' });
  base = `/api/projects/${(await lead.post('/api/projects').set(H).send({ name: 'Gaps', key: 'GAPS' })).body.data.id}`;
  other = `/api/projects/${(await outsider.post('/api/projects').set(H).send({ name: 'Other', key: 'GAPO' })).body.data.id}`;
  ai = await startFakeAi();
});
after(async () => {
  for (const k of ['AI_PROVIDER', 'GROQ_API_KEY', 'GROQ_BASE_URL']) delete process.env[k];
  await ai.close(); await prisma.$disconnect();
});

test('changing the wording of a requirement marks its test cases until someone looks at them', async () => {
  const req = await made('/requirements', { title: 'Lock after 5 tries' });
  const [a, b] = [await made('/testcases', { title: 'Locks the account', steps: ['Try'], expectedResult: 'Locked', requirementRef: req.code }), await made('/testcases', { title: 'Shows a message', steps: ['Try'], expectedResult: 'Text', requirementRef: req.code })];
  assert.equal((await send('patch', `/requirements/${req.id}`, { priority: 'P0', title: 'Lock after 5 tries' })).body.data.recheck, 0, 'only new wording counts');
  assert.equal((await send('patch', `/requirements/${req.id}`, { title: 'Lock after 3 tries' })).body.data.recheck, 2);
  await send('patch', `/requirements/${req.id}`, { description: 'Counted for one hour' });
  assert.equal((await got(`/testcases/${a.id}`)).recheck, req.code, 'the ID is there once');
  assert.equal((await got('/testcases?recheck=1')).total, 2);
  await send('post', `/testcases/${a.id}/checked`);
  await send('patch', `/testcases/${b.id}`, { priority: 'P1' });
  assert.deepEqual((await got('/testcases?recheck=1')).items.map((t) => t.code), [b.code], 'a new priority is no answer');
  await send('patch', `/testcases/${b.id}`, { steps: ['Try 3 times'] });
  assert.equal((await got('/testcases?recheck=1')).total, 0);
});

test('gaps are found without AI, answered by a person, and gone once solved', async () => {
  const req = await made('/requirements', { title: 'Guests can pay' });
  for (const title of ['Pay with a saved card', 'Verify pay with the saved card', 'Refund an order']) await made('/testcases', { title, module: 'Payment', steps: ['Go'], expectedResult: 'ok' });
  await prisma.testCase.updateMany({ where: { title: 'Refund an order' }, data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } });
  let points = await check();
  const find = (word) => points.find((p) => p.text.includes(word));
  assert.deepEqual([find('Guests can pay').kind, find('saved card').kind, find('Refund').kind, find('“Payment” has 3').kind], ['GAP', 'DUPLICATE', 'OLD', 'GAP']);
  const pair = find('saved card');
  assert.equal((await send('patch', `/testing-points/${pair.id}`, { state: 'REJECTED' })).status, 400, 'a reason is needed');
  assert.equal((await send('patch', `/testing-points/${pair.id}`, { state: 'REJECTED', reason: 'Two kinds of card' })).body.data.decidedBy.name, 'Gita');
  await made('/testcases', { title: 'Guest checkout', type: 'NEGATIVE', module: 'Payment', steps: ['Go'], expectedResult: 'ok', requirementRef: req.code });
  points = await check();
  assert.equal(find('Guests can pay'), undefined);
  assert.equal(find('“Payment” has'), undefined);
  assert.equal(find('saved card').state, 'REJECTED', 'an answer is not asked again');
  // Projects never mix.
  assert.equal((await outsider.get(`${base}/testing-points`)).status, 404);
  assert.equal((await outsider.patch(`${other}/testing-points/${pair.id}`).set(H).send({ state: 'OPEN' })).status, 404);
});

test('the AI adds points only when it is set up, and cannot point at things that do not exist', async () => {
  assert.match((await send('post', '/testing-points/check', { ai: true })).body.message, /not set up/);
  Object.assign(process.env, { AI_PROVIDER: 'groq', GROQ_API_KEY: 'test-key', GROQ_BASE_URL: ai.url });
  ai.state.replies.push(JSON.stringify({ points: [{ kind: 'GAP', text: 'Nobody tests a payment that times out.', codes: ['GAPS-TC-001', 'GAPS-TC-999', 'GAPO-TC-001'] }, { kind: 'RELEASE', text: 'Ready to release now.' }] }));
  const mine = (await check({ ai: true })).filter((p) => p.byAi);
  assert.deepEqual(mine.map((p) => [p.text, p.codes]), [['Nobody tests a payment that times out.', ['GAPS-TC-001']]]);
  assert.match(ai.state.calls.at(-1).messages[0].content, /already answered[\s\S]*saved card/);
  assert.equal((await check()).filter((p) => p.byAi).length, 1, 'a check without AI keeps the points of the AI');
  ai.state.replies.push('no idea');
  assert.equal((await send('post', '/testing-points/check', { ai: true })).status, 502);
});

test('a bug found by a customer: the reason, the history, the gap and the report', async () => {
  const bug = await made('/bugs', { title: 'Total is negative', foundBy: 'CUSTOMER' });
  assert.ok((await check()).some((p) => p.codes.includes(bug.code)));
  assert.equal((await send('patch', `/bugs/${bug.id}`, { missedReason: 'BAD' })).status, 400);
  const saved = (await send('patch', `/bugs/${bug.id}`, { missedReason: 'NO_TEST', missedNote: 'Test two coupons' })).body.data;
  assert.deepEqual([saved.foundBy, saved.missedReason, saved.events.at(-1).field], ['CUSTOMER', 'NO_TEST', 'missedReason']);
  const tc = await made('/testcases', { title: 'Two coupons', steps: ['Add'], expectedResult: 'Not below 0' });
  await send('patch', `/bugs/${bug.id}`, { testCaseId: tc.id });
  assert.ok(!(await check()).some((p) => p.codes.includes(bug.code)));
  assert.deepEqual((await got('/reports')).defects.missed, { total: 1, byReason: { NO_TEST: 1 } });
});

test('requirements remember the document they came from', async () => {
  const id = base.split('/').pop();
  const user = await prisma.user.findUnique({ where: { email: 'gita@gaps.test' } });
  const doc = await prisma.document.create({ data: { projectId: id, name: 'spec.md', mimeType: 'text/markdown', size: 1, data: Buffer.from('x'), status: 'READY', uploadedById: user.id } });
  const { codes } = await made('/requirements/bulk', { documentId: doc.id, items: [{ title: 'From the document' }] });
  assert.equal((await got(`/requirements/${codes[0]}`)).document.name, 'spec.md');
  assert.deepEqual((await got('/documents')).documents[0].requirements, [{ code: codes[0] }]);
  assert.equal((await outsider.post(`${other}/requirements/bulk`).set(H).send({ documentId: doc.id, items: [{ title: 'Not mine' }] })).status, 400);
});

test('the release page says what was not tested; the shared page does not name requirements', async () => {
  await made('/requirements', { title: 'Secret plan' });
  const release = await made('/releases', { name: '9.0', status: 'TESTING' });
  await made('/runs', { name: 'Round one', releaseId: release.id, select: { mode: 'all' } });
  const page = await got(`/releases/${release.id}`);
  assert.equal(page.untestedTotal, page.total);
  assert.ok(page.uncovered.some((r) => r.title === 'Secret plan'));
  assert.ok(page.risks.some((r) => /not run/.test(r)));
  const { shareToken } = await made(`/releases/${release.id}/share`);
  assert.ok(!JSON.stringify((await request(app).get(`/api/share/releases/${shareToken}`)).body).includes('Secret plan'));
});
