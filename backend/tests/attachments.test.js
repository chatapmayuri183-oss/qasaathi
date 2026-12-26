import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { detectType } from '../src/utils/files.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a0f60000000049454e44ae426082', 'hex');
after(() => prisma.$disconnect());

test('file type is decided by content, not name', () => {
  assert.equal(detectType(PNG, 'shot.txt'), 'image/png');
  assert.equal(detectType(Buffer.from('%PDF-1.7 ...'), 'x.bin'), 'application/pdf');
  assert.equal(detectType(Buffer.from('ERROR at line 4'), 'app.log'), 'text/plain');
  assert.equal(detectType(Buffer.from('<svg onload=alert(1)>'), 'evil.svg'), null);
  assert.equal(detectType(Buffer.from('<html><script>x</script>'), 'page.html'), null);
  assert.equal(detectType(Buffer.from([0x4d, 0x5a, 0x00, 0x01]), 'notes.txt'), null); // binary named .txt
});

test('upload, list, download, delete attachments; limits enforced', async () => {
  await qa.post('/api/auth/register').set(H).send({ name: 'Att QA', email: 'att@x.test', password: 'Passw0rd!' });
  const base = `/api/projects/${(await qa.post('/api/projects').set(H).send({ name: 'Att', key: 'ATTP' })).body.data.id}/bugs`;
  const bug = (await qa.post(base).set(H).send({ title: 'Button misaligned' })).body.data;
  const upload = (buf, name, type = 'application/octet-stream') =>
    qa.post(`${base}/${bug.id}/attachments`).set(H).set('Content-Type', type).set('X-File-Name', encodeURIComponent(name)).send(buf);

  const shot = await upload(PNG, 'screen shot (1).png', 'image/png');
  assert.equal(shot.status, 201);
  assert.deepEqual([shot.body.data.mimeType, shot.body.data.fileName], ['image/png', 'screen shot (1).png']);
  assert.equal((await upload(Buffer.from('trace...'), 'console.log', 'text/plain')).status, 201);
  assert.equal((await upload(Buffer.from('<svg/>'), 'x.svg', 'image/svg+xml')).status, 415);
  assert.equal((await upload(Buffer.alloc(0), 'empty.txt')).status, 400);
  assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1, 65), 'huge.txt')).status, 413);

  const detail = (await qa.get(`${base}/${bug.id}`)).body.data;
  assert.equal(detail.attachments.length, 2);
  assert.equal(detail.attachments[0].data, undefined); // file bytes never sent in the bug JSON
  const img = await qa.get(`${base}/${bug.id}/attachments/${shot.body.data.id}`).buffer(true);
  assert.equal(img.headers['content-type'], 'image/png');
  assert.match(img.headers['content-disposition'], /^inline/);
  assert.deepEqual(Buffer.from(img.body), PNG);
  const log = await qa.get(`${base}/${bug.id}/attachments/${detail.attachments[1].id}`);
  assert.match(log.headers['content-disposition'], /^attachment/);

  for (let i = 0; i < 8; i += 1) await upload(Buffer.from(`log ${i}`), `l${i}.txt`);
  assert.equal((await upload(Buffer.from('one too many'), 'x.txt')).status, 409);
  assert.equal((await qa.delete(`${base}/${bug.id}/attachments/${shot.body.data.id}`).set(H)).status, 200);
  assert.equal((await qa.get(`${base}/${bug.id}/attachments/${shot.body.data.id}`)).status, 404);
});
