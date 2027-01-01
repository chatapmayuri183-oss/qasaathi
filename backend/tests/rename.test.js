// The app was renamed. Accounts, open pages and scripts from before the rename must keep working.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { renameDemoUsers } from '../prisma/rename-demo.js';

const OLD = { email: 'viewer@testpilot.local' };
const NEW = { email: 'viewer@qasaathi.local' };
after(async () => { await prisma.user.deleteMany({ where: { email: { in: [OLD.email, NEW.email] } } }); await prisma.$disconnect(); });

test('a demo login gets its new address and stays the same account', async () => {
  await prisma.user.deleteMany({ where: { email: { in: [OLD.email, NEW.email] } } });
  const before = await prisma.user.create({ data: { ...OLD, name: 'Demo Viewer', role: 'VIEWER', passwordHash: 'same' } });
  await renameDemoUsers(prisma);
  const now = await prisma.user.findUnique({ where: NEW });
  assert.equal(now.id, before.id);
  assert.equal(now.passwordHash, 'same');
  // A second run, or an address that is taken, changes nothing.
  await prisma.user.create({ data: { ...OLD, name: 'Other', role: 'VIEWER', passwordHash: 'x' } });
  await renameDemoUsers(prisma);
  assert.ok(await prisma.user.findUnique({ where: OLD }));
});

test('the request header accepts the new and the old value, and nothing else', async () => {
  const send = (value) => request(app).post('/api/auth/login').set('X-Requested-With', value).send({});
  assert.equal((await send('something')).status, 403);
  for (const value of ['qasaathi', 'testpilot']) assert.notEqual((await send(value)).status, 403);
});
