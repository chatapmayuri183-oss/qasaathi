import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { Document, Packer, Paragraph } from 'docx';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { chunkPages } from '../src/rag/chunk.js';
import { bm25, tokenize } from '../src/rag/search.js';
import { makePdf, startFakeAi } from './fakeAi.js';

const H = { 'X-Requested-With': 'testpilot' };
const qa = request.agent(app);
let fake, base, root;
const SPEC = `# Login\n\nUsers log in with email and password. After 5 failed attempts the account is locked for 15 minutes.\n\n# Payments\n\nCheckout supports UPI and credit cards. Refunds are processed within 7 working days.`;

before(async () => {
  fake = await startFakeAi();
  Object.assign(process.env, { AI_PROVIDER: 'groq', GROQ_API_KEY: 'k', GROQ_BASE_URL: `${fake.url}/v1`, EMBEDDINGS_PROVIDER: '' });
  await qa.post('/api/auth/register').set(H).send({ name: 'Doc QA', email: 'doc@x.test', password: 'Passw0rd!' });
  const id = (await qa.post('/api/projects').set(H).send({ name: 'Docs', key: 'DOCS' })).body.data.id;
  base = `/api/projects/${id}/documents`;
  root = `/api/projects/${id}/ai`;
});
after(async () => { fake.close(); Object.assign(process.env, { AI_PROVIDER: '', EMBEDDINGS_PROVIDER: '' }); await prisma.$disconnect(); });

const upload = (buf, name) => qa.post(base).set(H).set('Content-Type', 'application/octet-stream').set('X-File-Name', encodeURIComponent(name)).send(buf);
const ask = async (content, extra = {}) => {
  const id = (await qa.post(`${root}/sessions`).set(H)).body.data.id;
  return qa.post(`${root}/sessions/${id}/messages`).set(H).send({ content, ...extra });
};

test('chunking keeps pages and headings; BM25 ranks the right chunk first', () => {
  const chunks = chunkPages([{ page: 1, text: SPEC }, { page: 2, text: 'Second page text that is long enough.' }], { size: 120, overlap: 30 });
  assert.ok(chunks.length >= 3);
  assert.equal(chunks.find((c) => c.text.includes('UPI')).heading, 'Payments');
  assert.equal(chunks.at(-1).page, 2);
  assert.deepEqual(tokenize('The Accounts are LOCKED!'), ['account', 'locked']);
  const scores = bm25(chunks, 'how long is the account locked');
  assert.equal(chunks[scores.indexOf(Math.max(...scores))].heading, 'Login');
});

test('upload: Markdown, PDF (with pages) and Word are read; other files are refused', async () => {
  const md = await upload(Buffer.from(SPEC), 'requirements.md');
  assert.equal(md.status, 201);
  assert.equal(md.body.data.status, 'READY');
  assert.ok(md.body.data.chunkCount >= 1);

  const pdf = await upload(makePdf(['Password reset links expire after one hour for security.', 'Order tracking shows live courier location on a map.']), 'spec.pdf');
  assert.deepEqual([pdf.body.data.status, pdf.body.data.pages], ['READY', 2]);
  const detail = (await qa.get(`${base}/${pdf.body.data.id}`)).body.data;
  assert.equal(detail.chunks.find((c) => c.text.includes('courier')).page, 2);

  const docx = Buffer.from(await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Wishlist items are kept for 90 days for signed-in users.')] }] })));
  assert.equal((await upload(docx, 'wishlist.docx')).body.data.status, 'READY');

  assert.equal((await upload(Buffer.from('MZ\x00\x00binary'), 'tool.exe')).status, 415);
  assert.equal((await upload(Buffer.from('<svg/>'), 'x.svg')).status, 415);
  const broken = await upload(Buffer.from('%PDF-1.4 this is not really a pdf'), 'broken.pdf');
  assert.equal(broken.body.data.status, 'FAILED');
  assert.match(broken.body.data.error, /Could not read/);

  const found = (await qa.get(`${base}/search?q=password reset expire`)).body.data;
  assert.equal(found.results[0].documentName, 'spec.pdf');
  assert.equal(found.results[0].page, 1);
  assert.equal(found.method, 'keyword');
});

test('ask documents: answer cites numbered sources; no match → honest "not found" without calling the AI', async () => {
  fake.state.replies = ['Accounts lock for 15 minutes after 5 failed attempts [1].'];
  const res = await ask('How long is an account locked after failed logins?', { mode: 'documents' });
  assert.equal(res.status, 201);
  const system = fake.state.calls.at(-1).messages[0].content;
  assert.match(system, /SOURCES:\n\[1\] requirements\.md, section "Login":\n[^[]*locked for 15 minutes/);
  const { sources, retrieval } = res.body.data.assistantMessage.meta;
  assert.equal(sources[0].documentName, 'requirements.md');
  assert.equal(retrieval, 'keyword');

  const calls = fake.state.calls.length;
  const none = await ask('What is the office canteen menu?', { mode: 'documents' });
  assert.match(none.body.data.assistantMessage.content, /could not find anything/);
  assert.equal(none.body.data.assistantMessage.meta.notFound, true);
  assert.equal(fake.state.calls.length, calls); // the AI was not asked to guess

  const md = (await qa.get(base)).body.data.documents.find((d) => d.name === 'requirements.md');
  const only = await ask('courier map tracking', { mode: 'documents', documentIds: [md.id] });
  assert.equal(only.body.data.assistantMessage.meta.notFound, true); // restricted to one document
});

test('generate test cases using documents as context', async () => {
  fake.state.replies = [JSON.stringify({ testCases: [{ title: 'Refund within 7 days', expectedResult: 'Refund processed' }] })];
  const res = await ask('test cases for refunds', { mode: 'testcases', useDocuments: true });
  assert.equal(res.status, 201);
  assert.match(fake.state.calls.at(-1).messages[0].content, /REFERENCE DOCUMENTS[\s\S]*Refunds are processed within 7 working days/);
  assert.equal(res.body.data.assistantMessage.meta.sources[0].documentName, 'requirements.md');
});

test('extract requirements from a document, review, save in bulk', async () => {
  const md = (await qa.get(base)).body.data.documents.find((d) => d.name === 'requirements.md');
  fake.state.replies = [JSON.stringify({ requirements: [
    { title: 'Lock account after 5 failed logins', acceptanceCriteria: ['Locked 15 minutes'], priority: 'p0', module: 'Login' },
    { title: 'x' }, { title: 'Refunds within 7 working days', priority: 'urgent' },
  ] })];
  const res = await qa.post(`${base}/${md.id}/extract-requirements`).set(H);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.requirements.map((r) => [r.title, r.priority]), [['Lock account after 5 failed logins', 'P0'], ['Refunds within 7 working days', 'P2']]);
  assert.equal(res.body.data.requirements[0].acceptanceCriteria, 'Locked 15 minutes');
  const saved = await qa.post(base.replace('/documents', '/requirements/bulk')).set(H).send({ items: res.body.data.requirements });
  assert.deepEqual(saved.body.data.codes, ['DOCS-REQ-001', 'DOCS-REQ-002']);
});

test('with an embeddings provider, chunks are embedded and search becomes hybrid', async () => {
  Object.assign(process.env, { EMBEDDINGS_PROVIDER: 'gemini', GEMINI_API_KEY: 'g', GEMINI_BASE_URL: `${fake.url}/v1beta` });
  const res = await upload(Buffer.from('Gift cards can be redeemed at checkout and never expire.'), 'giftcards.txt');
  assert.equal(res.body.data.embeddingModel, 'gemini-embedding-2');
  const stored = await prisma.documentChunk.findFirst({ where: { documentId: res.body.data.id } });
  assert.equal(stored.embedding.length, 768);
  const found = (await qa.get(`${base}/search?q=gift card expiry`)).body.data;
  assert.equal(found.method, 'hybrid');
  assert.equal(found.results[0].documentName, 'giftcards.txt');
  process.env.EMBEDDINGS_PROVIDER = '';
  assert.equal((await qa.delete(`${base}/${res.body.data.id}`).set(H)).status, 200);
});
