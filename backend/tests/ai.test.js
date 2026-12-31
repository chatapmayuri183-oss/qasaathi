import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { normalizeCase } from '../src/routes/ai.js';

// A fake LLM server that speaks both the Groq (OpenAI-style) and Gemini formats.
const fake = { replies: [], status: 200, calls: [] };
let server, base;
const H = { 'X-Requested-With': 'testpilot' };
const owner = request.agent(app);
const stranger = request.agent(app);
let projectId, root;

const VALID = JSON.stringify({
  summary: 'Login coverage',
  assumptions: ['Email is the username'],
  testCases: [
    { title: 'Login with valid email and password', module: 'Login', type: 'positive', priority: 'p0',
      steps: ['1. Open login', '2) Enter valid details', 'Step 3: Click Log in'], testData: ['a@b.co', 'Passw0rd'], expectedResult: 'Dashboard opens' },
    { title: 'Login with empty password', type: 'not-a-type', priority: 'urgent', steps: 'Open login\nLeave password empty', expected: 'Validation message shown' },
    { title: 'x', expectedResult: 'dropped: title too short' },
  ],
});

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      fake.calls.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      const reply = fake.replies.length ? fake.replies.shift() : 'ok';
      const status = typeof reply === 'object' ? reply.status : fake.status;
      res.writeHead(status, { 'content-type': 'application/json' });
      if (status !== 200) return res.end(JSON.stringify({ error: { message: 'fake failure' } }));
      res.end(JSON.stringify(req.url.includes('generateContent')
        ? { candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: reply }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 } }
        : { choices: [{ message: { content: reply } }], usage: { prompt_tokens: 11, completion_tokens: 22 } }));
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  process.env.GROQ_BASE_URL = `${base}/v1`;
  process.env.GEMINI_BASE_URL = `${base}/v1beta`;

  await owner.post('/api/auth/register').set(H).send({ name: 'AI Owner', email: 'ai-owner@x.test', password: 'Passw0rd!' });
  await stranger.post('/api/auth/register').set(H).send({ name: 'Stranger', email: 'ai-stranger@x.test', password: 'Passw0rd!' });
  projectId = (await owner.post('/api/projects').set(H).send({ name: 'AI Project', key: 'AIP' })).body.data.id;
  root = `/api/projects/${projectId}/ai`;
});
after(async () => { server.close(); await prisma.$disconnect(); });

const newSession = async () => (await owner.post(`${root}/sessions`).set(H)).body.data.id;
const send = (id, body) => owner.post(`${root}/sessions/${id}/messages`).set(H).send(body);

test('without configuration the assistant says so clearly instead of pretending', async () => {
  process.env.AI_PROVIDER = '';
  assert.equal((await owner.get('/api/ai/status')).body.data.configured, false);
  const res = await send(await newSession(), { content: 'hello' });
  assert.equal(res.status, 503);
  assert.match(res.body.message, /not set up/);
});

test('status reports provider and model but never the key', async () => {
  Object.assign(process.env, { AI_PROVIDER: 'groq', GROQ_API_KEY: 'gsk_secret_value' });
  const res = await owner.get('/api/ai/status');
  assert.deepEqual([res.body.data.configured, res.body.data.provider, res.body.data.model], [true, 'groq', 'openai/gpt-oss-120b']);
  assert.doesNotMatch(res.text, /gsk_secret_value/);
});

test('chat: answer is saved, title is set, history is sent with the next message', async () => {
  fake.calls = [];
  fake.replies = ['First answer', 'Second answer'];
  const id = await newSession();
  assert.equal((await send(id, { content: 'What is boundary value analysis?' })).status, 201);
  await send(id, { content: 'Give an example' });
  const last = fake.calls.at(-1);
  assert.equal(last.headers.authorization, 'Bearer gsk_secret_value');
  assert.equal(last.body.messages[0].role, 'system');
  assert.match(last.body.messages[0].content, /AI Project/);
  assert.deepEqual(last.body.messages.slice(1).map((m) => m.content), ['What is boundary value analysis?', 'First answer', 'Give an example']);
  const session = (await owner.get(`${root}/sessions/${id}`)).body.data;
  assert.equal(session.title, 'What is boundary value analysis?');
  assert.equal(session.messages.length, 4);
  assert.deepEqual(session.messages[3].meta.usage, { input: 11, output: 22 });
});

test('test case generation: JSON mode, messy output normalised, then saved into Test Cases', async () => {
  fake.calls = [];
  fake.replies = ['```json\n' + VALID + '\n```'];
  const res = await send(await newSession(), { content: 'Login page with email and password', mode: 'testcases' });
  assert.equal(res.status, 201);
  assert.deepEqual(fake.calls[0].body.response_format, { type: 'json_object' });
  const cases = res.body.data.assistantMessage.meta.testCases;
  assert.equal(cases.length, 2);
  assert.deepEqual(cases[0].steps, ['Open login', 'Enter valid details', 'Click Log in']);
  assert.deepEqual([cases[0].type, cases[0].priority, cases[0].testData], ['POSITIVE', 'P0', 'a@b.co\nPassw0rd']);
  assert.deepEqual([cases[1].type, cases[1].priority, cases[1].expectedResult], ['FUNCTIONAL', 'P2', 'Validation message shown']);
  assert.match(res.body.data.assistantMessage.content, /2 test cases/);

  const { id: messageId, sessionId } = res.body.data.assistantMessage;
  const save = (body) => owner.post(`${root}/sessions/${sessionId}/messages/${messageId}/save`).set(H).send(body);
  assert.equal((await save({ indexes: [] })).status, 400);
  const saved = await save({ indexes: [1, 0, 1, 9] }); // duplicates and out-of-range indexes ignored
  assert.equal(saved.status, 201);
  assert.deepEqual(saved.body.data.savedCodes, ['AIP-TC-001', 'AIP-TC-002']);
  assert.deepEqual(saved.body.data.savedIndexes, [1, 0]);
  assert.equal((await save({ indexes: [0] })).status, 409); // cannot save twice
  const stored = await owner.get(`/api/projects/${projectId}/testcases?search=empty password`);
  assert.equal(stored.body.data.items[0].expectedResult, 'Validation message shown');
  const activity = await prisma.activityLog.findFirst({ where: { projectId }, orderBy: { createdAt: 'desc' } });
  assert.equal(activity.message, 'Added 2 test cases from the AI assistant');
});

test('bad JSON is retried once; if still bad, nothing is saved', async () => {
  fake.replies = ['not json', VALID];
  const id = await newSession();
  assert.equal((await send(id, { content: 'cases please', mode: 'testcases' })).status, 201);

  fake.replies = ['still not json', '{"testCases": []}'];
  const id2 = await newSession();
  const res = await send(id2, { content: 'cases please', mode: 'testcases' });
  assert.equal(res.status, 502);
  assert.equal((await owner.get(`${root}/sessions/${id2}`)).body.data.messages.length, 0);
});

test('provider errors become clear messages; fallback provider takes over', async () => {
  const id = await newSession();
  fake.replies = [{ status: 401 }];
  assert.match((await send(id, { content: 'hi' })).body.message, /did not accept the AI key/);
  fake.replies = [{ status: 429 }];
  assert.equal((await send(id, { content: 'hi' })).status, 429);

  Object.assign(process.env, { AI_FALLBACK_PROVIDER: 'gemini', GEMINI_API_KEY: 'g-key' });
  fake.calls = [];
  fake.replies = [{ status: 500 }, 'Answer from Gemini'];
  const res = await send(id, { content: 'hi' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.assistantMessage.content, 'Answer from Gemini'); // thought parts are dropped
  assert.equal(res.body.data.assistantMessage.meta.provider, 'gemini');
  assert.equal(fake.calls[1].headers['x-goog-api-key'], 'g-key');
  process.env.AI_FALLBACK_PROVIDER = '';
});

test('conversations are private to their owner; viewers cannot use the assistant', async () => {
  const id = await newSession();
  await owner.post(`/api/projects/${projectId}/members`).set(H).send({ email: 'ai-stranger@x.test' });
  assert.equal((await stranger.get(`${root}/sessions/${id}`)).status, 404);
  assert.equal((await stranger.get(`${root}/sessions`)).body.data.length, 0);
  await prisma.user.update({ where: { email: 'ai-stranger@x.test' }, data: { role: 'VIEWER' } });
  assert.equal((await stranger.post(`${root}/sessions`).set(H)).status, 403);
});

test('project data: included when ticked (live test cases, bugs, help), left out when unticked', async () => {
  const tc = await owner.post(`/api/projects/${projectId}/testcases`).set(H).send({ title: 'Checkout applies coupon once', expectedResult: 'Total reduced once' });
  await owner.post(`/api/projects/${projectId}/bugs`).set(H).send({ title: 'Coupon applied twice', severity: 'HIGH', testCaseId: tc.body.data.id });
  const id = await newSession();
  const systemOf = () => fake.calls.at(-1).body.messages[0].content;

  fake.replies = ['ok', 'ok', JSON.stringify({ testCases: [{ title: 'New case title', expectedResult: 'x' }] }), '# Report'];
  await send(id, { content: 'Which bugs are open?' });
  assert.match(systemOf(), /PROJECT DATA/);
  assert.match(systemOf(), new RegExp(`${tc.body.data.code} \\| Checkout applies coupon once`));
  assert.match(systemOf(), /AIP-BUG-001 \| Coupon applied twice \| HIGH/);
  assert.match(systemOf(), /ABOUT TESTPILOT/);

  await send(id, { content: 'Which bugs are open?', useProjectData: false });
  assert.doesNotMatch(systemOf(), /PROJECT DATA|Coupon applied twice/);
  assert.match(systemOf(), /Project data access is off/);

  await send(id, { content: 'more cases', mode: 'testcases' });
  assert.match(systemOf(), /do not repeat them:\n[\s\S]*Checkout applies coupon once/);

  await send(id, { content: 'Test summary report for this project', mode: 'document' });
  assert.match(systemOf(), /Coupon applied twice/);
});

test('cases generated for a requirement are linked to it when saved', async () => {
  const requirement = (await owner.post(`/api/projects/${projectId}/requirements`).set(H).send({ title: 'Login lockout after 5 attempts' })).body.data;
  fake.replies = [VALID];
  const id = await newSession();
  const res = await send(id, { content: 'cases for lockout', mode: 'testcases', requirementId: requirement.id });
  assert.equal(res.body.data.assistantMessage.meta.requirementCode, requirement.code);
  const { id: messageId } = res.body.data.assistantMessage;
  await owner.post(`${root}/sessions/${id}/messages/${messageId}/save`).set(H).send({ indexes: [0, 1] });
  const linked = (await owner.get(`/api/projects/${projectId}/requirements/${requirement.id}`)).body.data;
  assert.equal(linked.testCases.length, 2);
  assert.equal((await send(id, { content: 'x', requirementId: 'nope' })).status, 400);
});

test('normalizeCase rejects junk', () => {
  assert.equal(normalizeCase(null), null);
  assert.equal(normalizeCase({ title: 'Valid title' }), null); // no expected result
  assert.equal(normalizeCase({ title: 'Valid title', expectedResult: 'ok' }).type, 'FUNCTIONAL');
});
