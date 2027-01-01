// The project page: everything of one project, nothing of another, and conversations stay private.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const lead = request.agent(app); const mate = request.agent(app); const outsider = request.agent(app);
let ours; let other; let leadId;
const post = async (a, path, body) => { const res = await a.post(`/api/projects${path}`).set(H).send(body); assert.ok(res.status < 300, res.body.message); return res.body.data; };
const register = async (a, name) => (await a.post('/api/auth/register').set(H).send({ name, email: `${name.toLowerCase()}@overview.test`, password: 'Passw0rd!' })).body.data.id;
const overview = async (a, id) => (await a.get(`/api/projects/${id}/overview`)).body.data;

before(async () => {
  leadId = await register(lead, 'Olga'); await register(mate, 'Mina'); await register(outsider, 'Otto');
  ours = (await post(lead, '', { name: 'Ours', key: 'OVA' })).id;
  other = (await post(lead, '', { name: 'Other', key: 'OVB' })).id;
  await post(lead, `/${ours}/members`, { email: 'mina@overview.test', role: 'VIEWER' });
});
after(() => prisma.$disconnect());

test('an empty project has an answer for every part', async () => {
  const d = await overview(lead, other);
  assert.equal(d.requirements.total, 0); assert.equal(d.testCases.total, 0); assert.equal(d.bugs.open, 0);
  assert.deepEqual([d.runs.items, d.documents.items, d.conversations.items, d.collections, d.releases.items], [[], [], [], [], []]);
});

test('shows what belongs to the project and nothing from another one', async () => {
  const requirement = await post(lead, `/${ours}/requirements`, { title: 'Guest checkout' });
  const tc = await post(lead, `/${ours}/testcases`, { title: 'Pay as guest', expectedResult: 'Paid', requirementRef: requirement.code });
  await post(lead, `/${ours}/testcases/${tc.id}/execute`, { status: 'FAILED', actualResult: 'Error' });
  await post(lead, `/${ours}/bugs`, { title: 'Guest cannot pay', severity: 'HIGH', priority: 'P1' });
  await post(lead, `/${ours}/runs`, { name: 'Round one', select: { mode: 'all' } });
  await post(lead, `/${ours}/api-tests/saved`, { name: 'Health', collection: 'Smoke', method: 'GET', url: 'https://example.com' });
  await post(lead, `/${other}/testcases`, { title: 'Secret of the other project', expectedResult: 'x' });
  const d = await overview(lead, ours);
  assert.equal(d.requirements.items[0].coverage, 'FAILING');
  assert.deepEqual([d.testCases.total, d.testCases.statuses.FAILED, d.bugs.open, d.bugs.severities.HIGH], [1, 1, 1, 1]);
  assert.equal(d.runs.items[0].counts.NOT_RUN, 1);
  assert.deepEqual(d.collections, [{ name: 'Smoke', requests: 1, lastRun: null }]);
  assert.doesNotMatch(JSON.stringify(d), /Secret of the other/);
  const card = (await lead.get('/api/projects')).body.data.find((p) => p.id === ours);
  assert.deepEqual([card.statuses, card.openBugs, card._count.requirements], [{ FAILED: 1 }, 1, 1]);
});

test('members see the project, but conversations only show to the person who had them; others get nothing', async () => {
  await prisma.chatSession.create({ data: { projectId: ours, userId: leadId, title: 'My private question', messages: { create: { role: 'user', content: 'Hi' } } } });
  assert.equal((await overview(lead, ours)).conversations.items[0].title, 'My private question');
  const seen = await overview(mate, ours);
  assert.equal(seen.testCases.total, 1);
  assert.equal(seen.conversations.total, 0);
  assert.equal((await outsider.get(`/api/projects/${ours}/overview`)).status, 404);
});
