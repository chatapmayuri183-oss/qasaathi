import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { outbox } from '../src/notify.js';

const H = { 'X-Requested-With': 'testpilot' };
const ana = request.agent(app);
const ben = request.agent(app);
const reg = (agent, name, email) => agent.post('/api/auth/register').set(H).send({ name, email, password: 'Passw0rd!' });
const tokenFrom = (text) => text.match(/token=([a-f0-9]{64})/)[1];

before(async () => {
  process.env.MAIL_TRANSPORT = 'memory';
  await reg(ana, 'Ana', 'ana@x.test');
  await reg(ben, 'Ben', 'ben@x.test');
});
after(async () => { delete process.env.MAIL_TRANSPORT; await prisma.$disconnect(); });

test('forgot password: same answer for unknown emails; link works once and revokes sessions', async () => {
  outbox.length = 0;
  const known = await request(app).post('/api/auth/forgot-password').set(H).send({ email: 'ben@x.test' });
  const unknown = await request(app).post('/api/auth/forgot-password').set(H).send({ email: 'nobody@x.test' });
  assert.equal(known.body.message, unknown.body.message);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, 'ben@x.test');
  const token = tokenFrom(outbox[0].text);
  assert.equal((await ben.get('/api/auth/me')).status, 200);

  assert.equal((await request(app).post('/api/auth/reset-password').set(H).send({ token, password: 'weak' })).status, 400);
  assert.equal((await request(app).post('/api/auth/reset-password').set(H).send({ token, password: 'N3wPassw0rd' })).status, 200);
  assert.equal((await request(app).post('/api/auth/reset-password').set(H).send({ token, password: 'Another1pass' })).status, 400); // used
  assert.equal((await ben.get('/api/auth/me')).status, 401); // old session ended
  assert.equal((await ben.post('/api/auth/login').set(H).send({ email: 'ben@x.test', password: 'N3wPassw0rd' })).status, 200);
});

test('expired links fail; admins can create links; others cannot', async () => {
  await request(app).post('/api/auth/forgot-password').set(H).send({ email: 'ana@x.test' });
  const token = tokenFrom(outbox.at(-1).text);
  await prisma.passwordReset.updateMany({ where: { usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await request(app).post('/api/auth/reset-password').set(H).send({ token, password: 'N3wPassw0rd' })).status, 400);

  const anaId = (await ana.get('/api/auth/me')).body.data.id;
  assert.equal((await ben.post(`/api/auth/users/${anaId}/reset-link`).set(H)).status, 403);
  await prisma.user.update({ where: { email: 'ben@x.test' }, data: { role: 'ADMIN' } });
  const link = await ben.post(`/api/auth/users/${anaId}/reset-link`).set(H);
  assert.match(link.body.data.link, /\/reset-password\?token=[a-f0-9]{64}$/);
  await prisma.user.update({ where: { email: 'ben@x.test' }, data: { role: 'QA_ENGINEER' } });
});

test('notifications: assignment and status changes, preferences, never for your own actions', async () => {
  outbox.length = 0;
  const project = (await ana.post('/api/projects').set(H).send({ name: 'Notify', key: 'NTFY' })).body.data;
  await ana.post(`/api/projects/${project.id}/members`).set(H).send({ email: 'ben@x.test' });
  const benId = (await ben.get('/api/auth/me')).body.data.id;
  const bug = (await ana.post(`/api/projects/${project.id}/bugs`).set(H).send({ title: 'Cart total wrong', assigneeId: benId })).body.data;

  const inbox = (await ben.get('/api/notifications')).body.data;
  assert.deepEqual(inbox.items.map((n) => n.type), ['bugAssigned', 'projectAdded']);
  assert.equal(inbox.unread, 2);
  assert.ok(outbox.some((m) => m.to === 'ben@x.test' && m.subject.includes('was assigned to you')));
  assert.equal((await ana.get('/api/notifications')).body.data.items.length, 0); // nothing for her own actions

  // Ana turns off status emails; Ben moves her bug → in-app notice yes, email no.
  await ana.put('/api/notifications/preferences').set(H).send({ email: { bugStatus: false } });
  outbox.length = 0;
  await ben.patch(`/api/projects/${project.id}/bugs/${bug.id}`).set(H).send({ status: 'IN_PROGRESS' });
  assert.equal((await ana.get('/api/notifications')).body.data.items[0].message, `${bug.code} moved from Assigned to In progress`);
  assert.equal(outbox.length, 0);
  assert.equal((await ana.get('/api/notifications/preferences')).body.data.prefs.email.bugStatus, false);

  await ben.post('/api/notifications/read').set(H).send({});
  assert.equal((await ben.get('/api/notifications')).body.data.unread, 0);
});

test('owner emails become admins and get alerts for new sign-ups and returning users', async () => {
  process.env.OWNER_EMAILS = 'Owner@x.test, second-owner@x.test';
  try {
    outbox.length = 0;
    const owner = request.agent(app);
    const r1 = await reg(owner, 'Owner', 'owner@x.test');
    assert.equal(r1.body.data.role, 'ADMIN');
    const r2 = await reg(request.agent(app), 'Stranger', 'stranger@x.test');
    assert.equal(r2.body.data.role, 'QA_ENGINEER'); // role still never comes from the request
    await new Promise((r) => setTimeout(r, 50));
    const alerts = outbox.filter((m) => m.subject.startsWith('TestPilot owner alert'));
    assert.equal(alerts.length, 2);
    assert.equal(alerts[0].to, 'owner@x.test, second-owner@x.test');
    assert.match(alerts[1].subject, /new user signed up: Stranger/);

    // A returning user triggers one alert per day; owners logging in trigger none.
    await prisma.user.update({ where: { email: 'stranger@x.test' }, data: { lastLoginAt: new Date(Date.now() - 2 * 86400_000) } });
    outbox.length = 0;
    const login = (email) => request(app).post('/api/auth/login').set(H).send({ email, password: 'Passw0rd!' });
    await Promise.all([login('stranger@x.test'), login('stranger@x.test')]); await login('owner@x.test');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(outbox.filter((m) => /Stranger is using TestPilot/.test(m.subject)).length, 1);
    assert.equal(outbox.filter((m) => /Owner is using/.test(m.subject)).length, 0);

    const users = await owner.get('/api/auth/users');
    const s = users.body.data.find((u) => u.email === 'stranger@x.test');
    assert.equal(s.loginCount, 3);
    assert.ok(s.lastLoginAt);
  } finally { delete process.env.OWNER_EMAILS; }
});

test('only owner emails are admins: owners are promoted on login, others cannot be made admin, users cannot see the user list', async () => {
  process.env.OWNER_EMAILS = 'boss@x.test';
  try {
    const boss = request.agent(app); const worker = request.agent(app);
    await reg(worker, 'Worker', 'worker@x.test');
    await reg(boss, 'Boss', 'boss@x.test');
    // An owner account that is not admin yet (created before OWNER_EMAILS) is promoted when it logs in.
    await prisma.user.update({ where: { email: 'boss@x.test' }, data: { role: 'QA_ENGINEER' } });
    const login = await boss.post('/api/auth/login').set(H).send({ email: 'boss@x.test', password: 'Passw0rd!' });
    assert.equal(login.body.data.role, 'ADMIN');
    const workerId = (await prisma.user.findUnique({ where: { email: 'worker@x.test' } })).id;
    const bossId = (await prisma.user.findUnique({ where: { email: 'boss@x.test' } })).id;
    assert.equal((await boss.patch(`/api/auth/users/${workerId}/role`).set(H).send({ role: 'ADMIN' })).status, 403);
    assert.equal((await boss.patch(`/api/auth/users/${workerId}/role`).set(H).send({ role: 'VIEWER' })).status, 200);
    assert.equal((await worker.get('/api/auth/users')).status, 403); // normal users never see the user list (or the admins)
    const users = (await boss.get('/api/auth/users')).body.data;
    assert.ok(users.some((u) => u.role === 'ADMIN') && users.some((u) => u.email === 'worker@x.test')); // the admin sees everyone
    // A second owner admin cannot demote the owner.
    process.env.OWNER_EMAILS = 'boss@x.test, boss2@x.test';
    const boss2 = request.agent(app); await reg(boss2, 'Boss Two', 'boss2@x.test');
    assert.equal((await boss2.patch(`/api/auth/users/${bossId}/role`).set(H).send({ role: 'QA_ENGINEER' })).status, 403);
  } finally { delete process.env.OWNER_EMAILS; }
});
