// Email over Brevo's HTTPS API (used where SMTP ports are blocked) and no request ever waits on email.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { parseSender, sendMail } from '../src/notify.js';

const H = { 'X-Requested-With': 'testpilot' };
let server; let received = []; let slow = false;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push({ key: req.headers['api-key'], body: JSON.parse(body) });
      if (slow) return; // never answers: like a blocked connection
      res.writeHead(201, { 'content-type': 'application/json' }).end('{"messageId":"1"}');
    });
  }).listen(0);
  process.env.BREVO_API_KEY = 'test-brevo-key';
  process.env.BREVO_API_URL = `http://127.0.0.1:${server.address().port}/v3/smtp/email`;
  process.env.SMTP_FROM = 'TestPilot AI <owner@x.test>';
  await request(app).post('/api/auth/register').set(H).send({ name: 'Mail User', email: 'mail-user@x.test', password: 'Passw0rd!' });
});
after(async () => {
  delete process.env.BREVO_API_KEY; delete process.env.BREVO_API_URL; delete process.env.SMTP_FROM;
  server.close(); await prisma.$disconnect();
});

test('sender is parsed from SMTP_FROM', () => {
  assert.deepEqual(parseSender('TestPilot AI <owner@x.test>'), { name: 'TestPilot AI', email: 'owner@x.test' });
  assert.deepEqual(parseSender('plain@x.test'), { email: 'plain@x.test' });
});

test('emails go out through the Brevo API with the key, sender and recipients', async () => {
  received = [];
  assert.equal(await sendMail({ to: 'a@x.test, b@x.test', subject: 'Hello', text: 'Body' }), true);
  assert.equal(received[0].key, 'test-brevo-key');
  assert.deepEqual(received[0].body.sender, { name: 'TestPilot AI', email: 'owner@x.test' });
  assert.deepEqual(received[0].body.to, [{ email: 'a@x.test' }, { email: 'b@x.test' }]);
  assert.equal(received[0].body.subject, 'Hello');
});

test('forgot password answers at once even when the email provider hangs, and the link is sent', async () => {
  received = []; slow = true;
  const started = Date.now();
  const res = await request(app).post('/api/auth/forgot-password').set(H).send({ email: 'mail-user@x.test' });
  assert.equal(res.status, 200);
  assert.ok(Date.now() - started < 3000, 'must not wait for the email provider');
  await new Promise((r) => setTimeout(r, 200));
  assert.match(received[0].body.textContent, /reset-password\?token=[a-f0-9]{64}/);
  slow = false;
});
