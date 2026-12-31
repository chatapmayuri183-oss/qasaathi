// Company sign-in with OpenID Connect: Google, Microsoft, or any provider with an issuer address (Okta, Keycloak, Auth0).
// Nothing is offered until its client ID and secret are set on the server.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { authenticate } from '../middleware/auth.js';
import { alertOwners, isOwnerEmail } from '../notify.js';
import { audit } from '../utils/audit.js';
import { HttpError, ok } from '../utils/http.js';
import { sendTicket } from '../utils/twoFactor.js';
import { openAccount } from './auth.js';

const env = (k) => (process.env[k] || '').trim();
/** The providers that are set up on this server. */
export function providers() {
  const list = [];
  const add = (id, name, issuer, prefix) => { if (env(`${prefix}_CLIENT_ID`) && env(`${prefix}_CLIENT_SECRET`)) list.push({ id, name, issuer, clientId: env(`${prefix}_CLIENT_ID`), secret: env(`${prefix}_CLIENT_SECRET`) }); };
  add('google', 'Google', 'https://accounts.google.com', 'GOOGLE');
  // One company's own directory only. With "common", anyone could make a directory and claim any email address.
  if (/^[\w.-]+$/.test(env('MICROSOFT_TENANT')) && !['common', 'organizations', 'consumers'].includes(env('MICROSOFT_TENANT'))) add('microsoft', 'Microsoft', `https://login.microsoftonline.com/${env('MICROSOFT_TENANT')}/v2.0`, 'MICROSOFT');
  if (env('OIDC_ISSUER')) add('company', env('OIDC_NAME') || 'your company account', env('OIDC_ISSUER').replace(/\/$/, ''), 'OIDC');
  return list;
}
const allowedDomains = () => env('SSO_ALLOWED_DOMAINS').toLowerCase().split(',').map((d) => d.trim().replace(/^@/, '')).filter(Boolean);

const found = new Map(); // issuer → its addresses, kept for an hour
async function getJson(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}
async function discover(p) {
  const known = found.get(p.issuer);
  if (known && known.until > Date.now()) return known.data;
  const data = await getJson(`${p.issuer}/.well-known/openid-configuration`);
  found.set(p.issuer, { data, until: Date.now() + 3600_000 });
  return data;
}

const STATE = 'tp_sso';
const cookie = { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/api/auth/sso' };
const random = () => crypto.randomBytes(32).toString('base64url');
const callbackOf = (p) => `${config.clientOrigin}/api/auth/sso/${p.id}/callback`;
const byId = (id) => { const p = providers().find((x) => x.id === id); if (!p) throw new HttpError(404, 'This way to sign in is not set up'); return p; };

/** The address of the provider's login page. What must come back is kept in a signed cookie of this browser. */
async function begin(res, p, linkTo) {
  const meta = await discover(p);
  const [state, nonce, verifier] = [random(), random(), random()];
  res.cookie(STATE, jwt.sign({ use: 'sso', p: p.id, state, nonce, verifier, linkTo }, config.jwtSecret, { expiresIn: '10m' }), { ...cookie, maxAge: 600_000 });
  const url = new URL(meta.authorization_endpoint);
  for (const [k, v] of Object.entries({ client_id: p.clientId, response_type: 'code', scope: 'openid email profile', redirect_uri: callbackOf(p), state, nonce,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })) url.searchParams.set(k, v);
  return url.href;
}

/** Checks the provider's signed answer: signature, issuer, receiver, age and the one-time number of this login. */
async function whoIsIt(p, code, kept) {
  const meta = await discover(p);
  const answer = await getJson(meta.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackOf(p), client_id: p.clientId, client_secret: p.secret, code_verifier: kept.verifier }) });
  const { header } = jwt.decode(answer.id_token || '', { complete: true }) || {};
  const { keys } = await getJson(meta.jwks_uri);
  const key = keys.find((k) => k.kid === header?.kid && k.kty === 'RSA');
  if (!key) throw new Error('unknown signing key');
  const claims = jwt.verify(answer.id_token, crypto.createPublicKey({ key, format: 'jwk' }), { algorithms: ['RS256'], issuer: meta.issuer, audience: p.clientId, clockTolerance: 60 });
  if (claims.nonce !== kept.nonce || !claims.sub) throw new Error('the answer belongs to another login');
  return claims;
}

const router = Router();
router.use(rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest, message: { success: false, message: 'Too many attempts, try again later' } }));

router.get('/mine', authenticate, async (req, res) => {
  const linked = await prisma.identity.findMany({ where: { userId: req.user.id }, select: { provider: true, email: true, createdAt: true } });
  ok(res, providers().map(({ id, name }) => ({ id, name, linked: linked.find((l) => l.provider === id) || null })));
});
router.delete('/mine/:provider', authenticate, async (req, res) => {
  const { count } = await prisma.identity.deleteMany({ where: { userId: req.user.id, provider: req.params.provider } });
  if (count) await audit('SIGN_IN_REMOVED', { userId: req.user.id, detail: req.params.provider });
  ok(res, null, 'Removed. Log in with your password from now on');
});
/** Connects a company account to the account that is logged in. */
router.post('/:provider/link', authenticate, async (req, res) => ok(res, { url: await begin(res, byId(req.params.provider), req.user.id) }));

const back = (res, page, problem) => { res.clearCookie(STATE, cookie); res.redirect(`${config.clientOrigin}${page}${problem ? `?sso=${encodeURIComponent(problem)}` : ''}`); };

router.get('/:provider/start', async (req, res) => {
  const p = byId(req.params.provider);
  try { res.redirect(await begin(res, p)); } catch (error) { console.error(`Sign-in with ${p.id} did not start:`, error.message); back(res, '/login', 'unavailable'); }
});

router.get('/:provider/callback', async (req, res) => {
  const p = byId(req.params.provider);
  let kept;
  try { kept = jwt.verify(req.cookies?.[STATE] || '', config.jwtSecret, { algorithms: ['HS256'] }); } catch { return back(res, '/login', 'expired'); }
  const page = kept.linkTo ? '/settings' : '/login';
  if (kept.use !== 'sso' || kept.p !== p.id || typeof req.query.state !== 'string' || req.query.state !== kept.state) return back(res, page, 'expired');
  if (typeof req.query.code !== 'string') return back(res, page, 'cancelled');
  let claims;
  try { claims = await whoIsIt(p, req.query.code, kept); } catch (error) { console.error(`Sign-in with ${p.id} failed:`, error.message); return back(res, page, 'failed'); }

  const email = String(claims.email || claims.preferred_username || '').toLowerCase();
  // Microsoft leaves this out; there the company's own directory answers for the address.
  if (!/^\S+@\S+\.\S+$/.test(email) || claims.email_verified === false || (p.id !== 'microsoft' && claims.email_verified !== true)) return back(res, page, 'unverified');
  const identity = await prisma.identity.findUnique({ where: { provider_subject: { provider: p.id, subject: claims.sub } }, include: { user: true } });

  if (kept.linkTo) {
    // The person must still be the one who asked for it.
    let me;
    try { await authenticate(req, res, () => {}); me = req.user; } catch { return back(res, '/login', 'expired'); }
    if (me.id !== kept.linkTo) return back(res, page, 'expired');
    if (identity) return back(res, page, identity.userId === me.id ? '' : 'taken');
    await prisma.identity.upsert({ where: { userId_provider: { userId: me.id, provider: p.id } }, update: { subject: claims.sub, email }, create: { userId: me.id, provider: p.id, subject: claims.sub, email } });
    await audit('SIGN_IN_ADDED', { userId: me.id, detail: `${p.name} (${email})` });
    return back(res, page);
  }

  let user = identity?.user;
  if (!user) {
    // An email address alone never opens an account that already exists: its owner connects it in Settings first.
    if (isOwnerEmail(email) || await prisma.user.findUnique({ where: { email } })) return back(res, page, 'connect');
    if (allowedDomains().length && !allowedDomains().includes(email.split('@')[1])) return back(res, page, 'domain');
    const name = String(claims.name || email.split('@')[0]).trim().slice(0, 80);
    user = await prisma.user.create({ data: { name: name.length < 2 ? email.slice(0, 80) : name, email, passwordHash: await bcrypt.hash(random(), 12), lastLoginAt: new Date(), identities: { create: { provider: p.id, subject: claims.sub, email } } } });
    await audit('REGISTERED', { userId: user.id, detail: `with ${p.name}` });
    alertOwners(`new user signed up: ${user.name}`, [`${user.name} <${user.email}> created an account with ${p.name}.`, `Role: ${user.role}`]);
  }
  if (user.twoFactorOn) { sendTicket(res, user); res.clearCookie(STATE, cookie); return res.redirect(`${config.clientOrigin}/login?step=code`); }
  await openAccount(res, user, `with ${p.name}`);
  return back(res, '/');
});

export default router;
