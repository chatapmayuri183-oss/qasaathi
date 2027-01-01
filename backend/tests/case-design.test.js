// Shared steps, data rows, custom fields, versions, reviews and exploratory sessions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';

const H = { 'X-Requested-With': 'testpilot' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const lead = request.agent(app); const tester = request.agent(app); const outsider = request.agent(app);
let base; let other; let leadId; let testerId;
const call = (method) => (a, path, body = {}) => a[method](`${base}${path}`).set(H).send(body);
const [post, patch, put, del] = ['post', 'patch', 'put', 'delete'].map(call);
const get = async (a, path) => (await a.get(`${base}${path}`)).body.data;
const register = async (a, name, email) => (await a.post('/api/auth/register').set(H).send({ name, email, password: 'Passw0rd!' })).body.data.id;
const made = (res) => { assert.ok(res.status < 300, `${res.status} ${res.body.message}`); return res.body.data; };
const newCase = async (body) => made(await post(tester, '/testcases', { title: 'A test', steps: ['Go'], expectedResult: 'ok', ...body }));

before(async () => {
  leadId = await register(lead, 'Dora Lead', 'dora@design.test'); testerId = await register(tester, 'Theo Tester', 'theo@design.test'); await register(outsider, 'Olaf Out', 'olaf@design.test');
  base = `/api/projects/${made(await lead.post('/api/projects').set(H).send({ name: 'Design', key: 'DSGN' })).id}`;
  other = `/api/projects/${made(await outsider.post('/api/projects').set(H).send({ name: 'Other', key: 'DSGO' })).id}`;
  made(await post(lead, '/members', { email: 'theo@design.test', role: 'TESTER' }));
});
after(() => prisma.$disconnect());

test('shared steps are filled in, change every test case that uses them, and are copied when deleted', async () => {
  const login = made(await post(tester, '/shared-steps', { name: 'Log in', steps: ['Open the page', 'Type the password'], stepExpected: ['', 'Dashboard opens'] }));
  assert.equal((await post(tester, '/shared-steps', { name: 'log in', steps: ['x'] })).status, 409);
  assert.equal((await post(tester, '/shared-steps', { name: 'Nested', steps: [`@shared:${login.id}`] })).status, 400);
  const tc = await newCase({ steps: [`@shared:${login.id}`, 'Open the cart'], stepExpected: ['', 'Cart is empty'] });
  let full = await get(tester, `/testcases/${tc.id}`);
  assert.deepEqual(full.steps, ['Open the page', 'Type the password', 'Open the cart']);
  assert.deepEqual(full.stepExpected, ['', 'Dashboard opens', 'Cart is empty']);
  assert.deepEqual(full.stepShared, ['Log in', 'Log in', '']);
  const result = made(await post(tester, `/testcases/${tc.id}/execute`, { status: 'PASSED' }));
  assert.equal(result.stepResults.length, 3);
  assert.equal(made(await put(tester, `/shared-steps/${login.id}`, { name: 'Log in', steps: ['Open the page', 'Use the fingerprint'] })).changedCases, 1);
  full = await get(tester, `/testcases/${tc.id}`);
  assert.equal(full.version, 2);
  assert.equal(full.steps[1], 'Use the fingerprint');
  assert.equal(full.executions[0].snapshot.steps[1], 'Type the password', 'an old result keeps the steps that were tested');
  assert.match((await tester.get(`${base}/testcases/export`)).text, /Use the fingerprint/);
  const versions = await get(tester, `/testcases/${tc.id}/versions`);
  assert.deepEqual(versions.map((v) => v.version), [2, 1]);
  assert.equal(versions[1].data.shown.steps[1], 'Type the password');
  // Another project cannot see or use them.
  assert.equal((await outsider.get(`${base}/shared-steps`)).status, 404);
  const foreign = made(await outsider.post(`${other}/testcases`).set(H).send({ title: 'Spy', steps: [`@shared:${login.id}`], expectedResult: 'x' }));
  assert.doesNotMatch(JSON.stringify((await outsider.get(`${other}/testcases/${foreign.id}`)).body), /fingerprint/);
  assert.equal(made(await del(tester, `/shared-steps/${login.id}`)).copiedTo, 1);
  full = await get(tester, `/testcases/${tc.id}`);
  assert.deepEqual(full.rawSteps, ['Open the page', 'Use the fingerprint', 'Open the cart']);
  assert.equal(full.version, 2);
});

test('data rows: the table is checked, every row has its result, and a failed row stops a pass', async () => {
  const bad = (dataTable) => post(tester, '/testcases', { title: 'Bad', expectedResult: 'x', dataTable });
  assert.equal((await bad({ columns: ['a', 'A'], rows: [] })).status, 400);
  assert.equal((await bad({ columns: ['a'], rows: [['1', '2']] })).status, 400);
  const tc = await newCase({ steps: ['Log in as {{user}}'], dataTable: { columns: ['user'], rows: [['admin'], ['guest']] } });
  assert.equal((await post(tester, `/testcases/${tc.id}/execute`, { status: 'PASSED', rowResults: ['PASSED', 'FAILED'] })).status, 400);
  const failed = made(await post(tester, `/testcases/${tc.id}/execute`, { status: 'FAILED', actualResult: 'Guest is refused', rowResults: ['PASSED', 'FAILED'] }));
  assert.deepEqual(failed.rowResults, ['PASSED', 'FAILED']);
  assert.deepEqual(failed.snapshot.dataTable.rows, [['admin'], ['guest']]);
  assert.deepEqual(made(await post(tester, `/testcases/${tc.id}/execute`, { status: 'PASSED' })).rowResults, ['PASSED', 'PASSED']);
  // Taking the table away is a change of the test.
  assert.equal(made(await patch(tester, `/testcases/${tc.id}`, { dataTable: { columns: [], rows: [] } })).version, 2);
});

test('custom fields: leads add them, values are checked, filtered and exported', async () => {
  assert.equal((await post(tester, '/fields', { entity: 'CASE', name: 'Browser', type: 'TEXT' })).status, 403);
  assert.equal((await post(lead, '/fields', { entity: 'CASE', name: 'Browser', type: 'SELECT' })).status, 400);
  const browser = made(await post(lead, '/fields', { entity: 'CASE', name: 'Browser', type: 'SELECT', options: ['Chrome', 'Safari'], required: true }));
  const minutes = made(await post(lead, '/fields', { entity: 'CASE', name: 'Minutes', type: 'NUMBER' }));
  const customer = made(await post(lead, '/fields', { entity: 'BUG', name: 'Customer hit', type: 'CHECKBOX' }));
  const create = (custom) => post(tester, '/testcases', { title: 'With fields', expectedResult: 'x', custom });
  assert.equal((await create({})).status, 400);
  assert.equal((await create({ [browser.id]: 'Opera' })).status, 400);
  assert.equal((await create({ [browser.id]: 'Chrome', [minutes.id]: 'many' })).status, 400);
  const tc = made(await create({ [browser.id]: 'Chrome', [minutes.id]: '5', unknown: 'x' }));
  assert.deepEqual(tc.custom, { [browser.id]: 'Chrome', [minutes.id]: 5 });
  assert.equal((await get(tester, `/testcases?custom=${browser.id}:Chrome`)).total, 1);
  assert.equal((await get(tester, `/testcases?custom=${browser.id}:Safari`)).total, 0);
  assert.match((await tester.get(`${base}/testcases/export?custom=${browser.id}:Chrome`)).text, /Browser.*Minutes[\s\S]*Chrome.*5/);
  const bug = made(await post(tester, '/bugs', { title: 'Seen by a customer', custom: { [customer.id]: 'true' } }));
  assert.equal(bug.custom[customer.id], true);
  assert.equal((await get(tester, `/bugs?custom=${customer.id}:true`)).total, 1);
  // A result or an edit elsewhere does not lose the values.
  made(await patch(tester, `/testcases/${tc.id}`, { title: 'New title' }));
  assert.equal((await get(tester, `/testcases/${tc.id}`)).custom[browser.id], 'Chrome');
  made(await del(lead, `/fields/${browser.id}`));
  assert.equal((await create({})).status, 201);
});

test('versions: every change of the text is kept and can be taken back', async () => {
  const tc = await newCase({ title: 'Versioned', steps: ['One'] });
  assert.equal((await get(tester, `/testcases/${tc.id}/versions`)).length, 1);
  made(await patch(tester, `/testcases/${tc.id}`, { priority: 'P0' })); // not the text
  assert.equal((await get(tester, `/testcases/${tc.id}`)).version, 1);
  made(await patch(lead, `/testcases/${tc.id}`, { steps: ['Two'] }));
  const back = made(await post(tester, `/testcases/${tc.id}/versions/1/restore`));
  assert.deepEqual(back.steps, ['One']);
  assert.equal(back.version, 3);
  const versions = await get(tester, `/testcases/${tc.id}/versions`);
  assert.deepEqual(versions.map((v) => [v.version, v.user.name]), [[3, 'Theo Tester'], [2, 'Dora Lead'], [1, 'Theo Tester']]);
  assert.equal((await post(tester, `/testcases/${tc.id}/versions/99/restore`)).status, 404);
  assert.equal((await outsider.get(`${base}/testcases/${tc.id}/versions`)).status, 404);
});

test('reviews: a second person approves, a change takes the approval away, and a run can use approved tests only', async () => {
  const tc = await newCase({ title: 'To review' });
  const review = (a, body, id = tc.id) => post(a, `/testcases/${id}/review`, body);
  assert.equal((await review(tester, { action: 'REQUEST', reviewerId: leadId })).status, 409); // not switched on
  assert.equal((await patch(tester, '', { reviewCases: true })).status, 403);
  made(await patch(lead, '', { reviewCases: true }));
  assert.equal((await review(tester, { action: 'REQUEST', reviewerId: testerId })).status, 400);
  made(await review(tester, { action: 'REQUEST', reviewerId: leadId }));
  assert.equal((await review(tester, { action: 'APPROVE' })).status, 409);
  assert.equal((await lead.get('/api/dashboard/my-work')).body.data.reviews[0].code, tc.code);
  assert.match(JSON.stringify((await lead.get('/api/notifications')).body.data), /asked you to review/);
  assert.equal((await review(lead, { action: 'CHANGES' })).status, 400);
  made(await review(lead, { action: 'CHANGES', note: 'Add the empty cart' }));
  made(await review(tester, { action: 'REQUEST', reviewerId: leadId }));
  made(await review(lead, { action: 'APPROVE' }));
  const full = await get(tester, `/testcases/${tc.id}`);
  assert.equal(full.reviewState, 'APPROVED');
  assert.deepEqual(full.reviews.map((r) => r.action), ['APPROVED', 'REQUESTED', 'CHANGES', 'REQUESTED']);
  const count = async () => made(await post(tester, '/runs/preview', { mode: 'all', approvedOnly: true })).count;
  assert.equal(await count(), 1);
  made(await patch(tester, `/testcases/${tc.id}`, { priority: 'P1' }));
  assert.equal(await count(), 1);
  made(await patch(tester, `/testcases/${tc.id}`, { steps: ['Something new'] }));
  assert.equal(await count(), 0);
  // A lead cannot approve what the lead sent for review, and many can be sent together.
  const two = await newCase({ title: 'Second' });
  made(await post(lead, '/testcases/bulk-review', { ids: [tc.id, two.id], action: 'REQUEST', reviewerId: testerId }));
  assert.equal((await review(lead, { action: 'APPROVE' })).status, 409);
  assert.equal(made(await post(tester, '/testcases/bulk-review', { ids: [tc.id, two.id], action: 'APPROVE' })).done, 2);
  assert.equal((await get(tester, '/testcases?review=APPROVED')).total, 2);
});

test('exploratory sessions: time without pauses, notes with screenshots, bugs and test cases from notes', async () => {
  const s = made(await post(tester, '/sessions', { charter: 'Find problems in checkout', area: 'Checkout', minutes: 45 }));
  assert.equal(s.code, 'DSGN-SES-001');
  await prisma.exploreSession.update({ where: { id: s.id }, data: { runningSince: new Date(Date.now() - 90_000) } });
  const at = `/sessions/${s.code}`;
  const note = made(await post(tester, `${at}/notes`, { kind: 'PROBLEM', text: 'Total is wrong' }));
  assert.ok(note.atSec >= 89 && note.atSec <= 95);
  made(await tester.post(`${base}${at}/notes/${note.id}/files`).set(H).set('Content-Type', 'image/png').set('X-File-Name', 'total.png').send(PNG));
  assert.equal((await post(lead, `${at}/state`, { state: 'PAUSED' })).body.data.elapsedSec >= 89, true);
  await new Promise((r) => { setTimeout(r, 1100); });
  assert.ok((await get(tester, at)).elapsedSec <= 95);
  const bug = made(await post(tester, `${at}/notes/${note.id}/bug`, { title: 'Total is wrong with a coupon' }));
  assert.equal(bug.module, 'Checkout');
  assert.equal((await get(tester, `/bugs/${bug.id}`)).attachments[0].fileName, 'total.png');
  assert.equal((await post(tester, `${at}/notes/${note.id}/bug`, { title: 'Again' })).status, 409);
  const idea = made(await post(tester, `${at}/notes`, { kind: 'IDEA', text: 'Check two coupons' }));
  made(await patch(tester, `${at}/notes/${idea.id}`, { text: 'Check three coupons' }));
  assert.equal((await get(tester, at)).notes[1].kind, 'IDEA', 'changing the text keeps the kind');
  assert.match(made(await post(tester, `${at}/notes/${idea.id}/test-case`, { title: 'Three coupons', expectedResult: 'Only one counts' })).code, /^DSGN-TC-/);
  made(await post(tester, `${at}/state`, { state: 'DONE' }));
  assert.equal((await post(tester, `${at}/notes`, { text: 'Late' })).status, 409);
  const [row] = await get(tester, '/sessions');
  assert.deepEqual([row.state, row.notes, row.bugs, row.cases], ['DONE', 2, 1, 1]);
  assert.equal((await tester.get('/api/search?q=checkout')).body.data.some((r) => r.link === `/sessions/${s.code}`), true);
  assert.equal((await outsider.get(`${base}${at}`)).status, 404);
  assert.equal((await del(tester, at)).status, 403);
  made(await del(lead, at));
  assert.equal((await get(tester, `/bugs/${bug.id}`)).code, bug.code);
});
