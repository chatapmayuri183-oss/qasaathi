// Two-step login, company sign-in, account events and the activity log of a project.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { codeFor, stepAt, toBase32 } from '../src/utils/twoFactor.js';

const H = { 'X-Requested-With': 'testpilot' };
const PASSWORD = 'Passw0rd!';
const post = (a, path, body = {}) => a.post(`/api${path}`).set(H).send(body);
const register = (a, name, email) => post(a, '/auth/register', { name, email, password: PASSWORD });
const login = (a, email) => post(a, '/auth/login', { email, password: PASSWORD });
let provider; let issuer; const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
let person; let twist = {}; let asked;

before(async () => {
  // A stand-in for Google, Microsoft or Okta.
  provider = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const send = (d, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.url.startsWith('/.well-known')) return send({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` });
    if (req.url === '/keys') return send({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    const form = new URLSearchParams(body);
    const challenge = crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url');
    if (form.get('client_secret') !== 'shh' || challenge !== asked.get('code_challenge')) return send({}, 400);
    return send({ id_token: jwt.sign({ nonce: asked.get('nonce'), email_verified: true, ...person, ...twist }, twist.key || privateKey, { algorithm: 'RS256', keyid: 'k1', issuer, audience: twist.audience || 'plimsure', expiresIn: 60 }) });
  });
  await new Promise((r) => { provider.listen(0, '127.0.0.1', r); });
  issuer = `http://127.0.0.1:${provider.address().port}`;
  Object.assign(process.env, { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: 'plimsure', OIDC_CLIENT_SECRET: 'shh', OIDC_NAME: 'Acme' });
});
after(async () => { provider.close(); for (const k of ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_NAME']) delete process.env[k]; await prisma.$disconnect(); });

test('codes match the examples of the standard (RFC 6238)', () => {
  const secret = toBase32(Buffer.from('12345678901234567890'));
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [20000000000, '353130']]) assert.equal(codeFor(secret, stepAt(seconds * 1000)), code);
});

test('two-step login: set up, log in with a code, no reuse, recovery codes, and switching it off', async () => {
  const me = request.agent(app); const phone = request.agent(app);
  await register(me, 'Tina Two', 'tina@two.test'); await login(phone, 'tina@two.test');
  assert.equal((await post(me, '/auth/two-factor/setup', { password: 'wrong1234' })).status, 400);
  const { secret, address } = (await post(me, '/auth/two-factor/setup', { password: PASSWORD })).body.data;
  assert.match(address, /^otpauth:\/\/totp\/Plimsure%3Atina%40two\.test\?secret=[A-Z2-7]{32}/);
  const stored = await prisma.user.findUnique({ where: { email: 'tina@two.test' } });
  assert.doesNotMatch(stored.twoFactorSecret, new RegExp(secret));
  assert.equal((await login(request.agent(app), 'tina@two.test')).body.data.needsCode, undefined, 'not on until it is confirmed');
  assert.equal((await post(me, '/auth/two-factor/enable', { code: '000000' })).status, 400);
  const now = stepAt();
  const on = await post(me, '/auth/two-factor/enable', { code: codeFor(secret, now - 1) });
  assert.equal(on.status, 200, on.body.message);
  const codes = on.body.data.recoveryCodes;
  assert.equal(codes.length, 10);
  assert.equal((await phone.get('/api/auth/me')).status, 401, 'other devices are logged out');
  assert.equal((await me.get('/api/auth/me')).body.data.twoFactorOn, true);

  const first = await login(phone, 'tina@two.test');
  assert.deepEqual(first.body.data, { needsCode: true });
  assert.equal((await phone.get('/api/auth/me')).status, 401);
  // The ticket between the two steps is not a session.
  const ticket = first.headers['set-cookie'].find((c) => c.startsWith('tp_step=')).split(';')[0].slice(8);
  assert.equal((await request(app).get('/api/auth/me').set('Cookie', `tp_token=${ticket}`)).status, 401);
  assert.equal((await post(phone, '/auth/login/code', { code: codeFor(secret, now - 1) })).status, 401, 'a used code does not work again');
  assert.equal((await post(phone, '/auth/login/code', { code: codeFor(secret, now) })).status, 200);
  assert.equal((await phone.get('/api/auth/me')).status, 200);
  assert.equal((await post(request.agent(app), '/auth/login/code', { code: codeFor(secret, now + 1) })).status, 401, 'no code without the password');

  const other = request.agent(app);
  await login(other, 'tina@two.test');
  assert.equal((await post(other, '/auth/login/code', { code: codes[0].toUpperCase() })).status, 200);
  await login(other, 'tina@two.test');
  assert.equal((await post(other, '/auth/login/code', { code: codes[0] })).status, 401);
  const fresh = (await post(me, '/auth/two-factor/recovery-codes', { password: PASSWORD, code: codes[1] })).body.data.recoveryCodes;
  assert.equal((await post(me, '/auth/two-factor/disable', { password: PASSWORD, code: codes[2] })).status, 400);
  assert.equal((await post(me, '/auth/two-factor/disable', { password: PASSWORD, code: fresh[0] })).status, 200);
  assert.equal((await login(other, 'tina@two.test')).body.data.email, 'tina@two.test');
});

test('ten wrong codes stop the guessing for that account', async () => {
  const me = request.agent(app);
  await register(me, 'Gus Guess', 'gus@two.test');
  const { secret } = (await post(me, '/auth/two-factor/setup', { password: PASSWORD })).body.data;
  await post(me, '/auth/two-factor/enable', { code: codeFor(secret, stepAt()) });
  const thief = request.agent(app); await login(thief, 'gus@two.test');
  for (let i = 0; i < 10; i += 1) assert.equal((await post(thief, '/auth/login/code', { code: '12345-abcde' })).status, 401);
  assert.equal((await post(thief, '/auth/login/code', { code: codeFor(secret, stepAt() + 1) })).status, 429);
});

/** Goes to the provider and comes back, as a browser would. Returns where the person ends up. */
async function visit(agent, startUrl) {
  const url = new URL(startUrl || (await agent.get('/api/auth/sso/company/start')).headers.location);
  assert.equal(url.origin, issuer);
  asked = url.searchParams;
  return (await agent.get(`/api/auth/sso/company/callback?code=abc&state=${twist.state || asked.get('state')}`)).headers.location.replace(config.clientOrigin, '');
}

test('company sign-in: new people get an account, existing accounts must be connected first', async () => {
  assert.deepEqual((await request(app).get('/api/auth/options')).body.data.sso, [{ id: 'company', name: 'Acme' }]);
  const nina = request.agent(app);
  person = { sub: 'n-1', email: 'Nina@Acme.test', name: 'Nina New' };
  assert.equal(await visit(nina), '/');
  assert.deepEqual([(await nina.get('/api/auth/me')).body.data.email, (await nina.get('/api/auth/me')).body.data.role], ['nina@acme.test', 'QA_ENGINEER']);
  person.email = 'renamed@acme.test'; // the provider's id decides, not the address
  const again = request.agent(app); await visit(again);
  assert.equal((await again.get('/api/auth/me')).body.data.email, 'nina@acme.test');

  const pat = request.agent(app); await register(pat, 'Pat Password', 'pat@acme.test');
  person = { sub: 'p-1', email: 'pat@acme.test' };
  const stranger = request.agent(app);
  assert.equal(await visit(stranger), '/login?sso=connect');
  assert.equal((await stranger.get('/api/auth/me')).status, 401);
  const { url } = (await post(pat, '/auth/sso/company/link')).body.data;
  assert.equal(await visit(pat, url), '/settings');
  assert.equal((await pat.get('/api/auth/sso/mine')).body.data[0].linked.email, 'pat@acme.test');
  assert.equal(await visit(stranger), '/');
  assert.equal((await stranger.get('/api/auth/me')).body.data.name, 'Pat Password');
  // One company account cannot open two Plimsure accounts.
  assert.equal(await visit(nina, (await post(nina, '/auth/sso/company/link')).body.data.url), '/settings?sso=taken');
  await pat.delete('/api/auth/sso/mine/company').set(H);
  assert.equal(await visit(request.agent(app)), '/login?sso=connect');
});

test('company sign-in refuses forged, foreign and unverified answers, and owner addresses', async () => {
  person = { sub: 'x-1', email: 'x@acme.test' };
  const result = async (t) => { twist = t; try { return await visit(request.agent(app)); } finally { twist = {}; } };
  assert.equal(await result({ state: 'other' }), '/login?sso=expired');
  assert.equal(await result({ nonce: 'other' }), '/login?sso=failed');
  assert.equal(await result({ audience: 'another-app' }), '/login?sso=failed');
  assert.equal(await result({ key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }), '/login?sso=failed');
  assert.equal(await result({ email_verified: false }), '/login?sso=unverified');
  process.env.SSO_ALLOWED_DOMAINS = 'corp.test'; assert.equal(await result({}), '/login?sso=domain'); delete process.env.SSO_ALLOWED_DOMAINS;
  process.env.OWNER_EMAILS = 'x@acme.test'; assert.equal(await result({}), '/login?sso=connect'); process.env.OWNER_EMAILS = '';
  assert.equal(await prisma.user.count({ where: { email: 'x@acme.test' } }), 0);
  assert.equal((await request(app).get('/api/auth/sso/google/start')).status, 404);
});

test('account events are for admins, the activity log of a project is for its leads', async () => {
  const boss = request.agent(app); const worker = request.agent(app); const outsider = request.agent(app);
  await register(boss, 'Bea Boss', 'bea@log.test'); await register(worker, 'Will Work', 'will@log.test'); await register(outsider, 'Ona Out', 'ona@log.test');
  await login(request.agent(app), 'ona@log.test'); await post(request.agent(app), '/auth/login', { email: 'ona@log.test', password: 'nope' });
  assert.equal((await boss.get('/api/auth/events')).status, 403);
  const { id } = (await post(boss, '/projects', { name: 'Logged', key: 'LOGP' })).body.data;
  await post(boss, `/projects/${id}/members`, { email: 'will@log.test', role: 'TESTER' });
  await post(worker, `/projects/${id}/testcases`, { title: 'Anything', expectedResult: 'ok' });
  assert.equal((await worker.get(`/api/projects/${id}/activity`)).status, 403);
  assert.equal((await outsider.get(`/api/projects/${id}/activity`)).status, 404);
  const log = (await boss.get(`/api/projects/${id}/activity?search=LOGP-TC`)).body.data;
  assert.deepEqual([log.total, log.items[0].user.name], [1, 'Will Work']);
  assert.equal((await boss.get(`/api/projects/${id}/activity?to=2020-01-01`)).body.data.total, 0);
  assert.match((await boss.get(`/api/projects/${id}/activity?format=csv`)).text, /Will Work/);

  const lost = await prisma.user.update({ where: { email: 'ona@log.test' }, data: { twoFactorOn: true } });
  assert.equal((await post(boss, `/auth/users/${lost.id}/two-factor/off`)).status, 403);
  await prisma.user.update({ where: { email: 'bea@log.test' }, data: { role: 'ADMIN' } });
  assert.equal((await post(boss, `/auth/users/${lost.id}/two-factor/off`)).status, 200);
  const { items } = (await boss.get(`/api/auth/events?userId=${lost.id}`)).body.data;
  assert.deepEqual(items.map((e) => e.type), ['TWO_STEP_OFF', 'LOGIN_FAILED', 'LOGIN', 'REGISTERED']);
  assert.equal(items[0].byName, 'Bea Boss');
});
