import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { authenticate, requireRole, setSession, COOKIE } from '../middleware/auth.js';
import crypto from 'node:crypto';
import { HttpError, ok, paging, parse } from '../utils/http.js';
import { audit } from '../utils/audit.js';
import { TICKET, checkSecondStep, newRecoveryCodes, newSecret, otpAddress, readTicket, sendTicket } from '../utils/twoFactor.js';
import { encrypt } from '../utils/secrets.js';
import { providers } from './sso.js';
import { alertOwners, isOwnerEmail, mailStatus, ownerEmails, recordLogin, sendMail } from '../notify.js';

const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: Number(process.env.AUTH_RATE_LIMIT) || 30, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest,
  message: { success: false, message: 'Too many attempts, try again later' } });
// Login counts only failed attempts: password guessing is still blocked, people who log in successfully never are.
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest,
  message: { success: false, message: 'Too many failed login attempts. Try again in 15 minutes or reset your password.' } });

const password = z.string().min(8, 'at least 8 characters').max(72)
  .regex(/[A-Za-z]/, 'needs a letter').regex(/\d/, 'needs a number');
const email = z.email().max(200).transform((s) => s.toLowerCase());
const name = z.string().trim().min(2).max(80);

export const publicUser = ({ id, name, email, role, settings, twoFactorOn }) => ({ id, name, email, role, settings: settings || {}, twoFactorOn: !!twoFactorOn });
const adminUser = (u) => ({ ...publicUser(u), createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, loginCount: u.loginCount });

router.post('/register', limiter, async (req, res) => {
  const data = parse(z.object({ name, email, password }), req.body);
  if (await prisma.user.findUnique({ where: { email: data.email } })) throw new HttpError(409, 'Email already registered');
  // Role is never taken from the request body: new accounts are QA_ENGINEER, except the
  // site owners listed in OWNER_EMAILS on the server, who become ADMIN.
  const owner = isOwnerEmail(data.email);
  const user = await prisma.user.create({
    data: { name: data.name, email: data.email, passwordHash: await bcrypt.hash(data.password, 12),
      role: owner ? 'ADMIN' : undefined, lastLoginAt: new Date(), loginCount: 1 },
  });
  setSession(res, user);
  await audit('REGISTERED', { userId: user.id });
  alertOwners(owner ? `owner account created (${user.email})` : `new user signed up: ${user.name}`,
    [`${user.name} <${user.email}> created an account.`, `Role: ${user.role}`, owner ? 'This email is in OWNER_EMAILS, so it is an admin.' : 'If you do not recognise this, you can change their role to Viewer in User Management.']);
  ok(res, publicUser(user), 'Account created', 201);
});

router.post('/login', loginLimiter, async (req, res) => {
  const data = parse(z.object({ email, password: z.string().min(1).max(72) }), req.body);
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) {
    if (user) await audit('LOGIN_FAILED', { userId: user.id, detail: 'wrong password' });
    throw new HttpError(401, 'Invalid email or password');
  }
  let user2 = user;
  // Owner emails are always admins (also accounts created before OWNER_EMAILS was set).
  if (isOwnerEmail(user.email) && user.role !== 'ADMIN') user2 = await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
  if (user2.twoFactorOn) { sendTicket(res, user2); return ok(res, { needsCode: true }, 'Enter the code from your authenticator app'); }
  await openAccount(res, user2);
  return ok(res, publicUser(user2), 'Logged in');
});

/** The password (or the company account) was right, and so was the code if one is needed. */
export async function openAccount(res, user, detail = '') {
  setSession(res, user);
  await audit('LOGIN', { userId: user.id, detail });
  recordLogin(user).catch((error) => console.error('Login record failed:', error.message));
}

// Second step: the code from the app, or a recovery code.
router.post('/login/code', loginLimiter, async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().min(6).max(40) }), req.body);
  const user = await readTicket(req);
  const how = await checkSecondStep(user, code);
  if (!how) { await audit('LOGIN_FAILED', { userId: user.id, detail: 'wrong code' }); throw new HttpError(401, 'This code is not right. Wait for the next one and try again'); }
  res.clearCookie(TICKET);
  await openAccount(res, user, how === 'recovery' ? 'with a recovery code' : 'with a code');
  ok(res, publicUser(user), how === 'recovery' ? 'Logged in. That recovery code cannot be used again' : 'Logged in');
});

/** What the login page can offer. */
router.get('/options', (_req, res) => ok(res, { sso: providers().map(({ id, name: title }) => ({ id, name: title })) }));

router.post('/logout', (_req, res) => { res.clearCookie(COOKIE); ok(res, null, 'Logged out'); });

router.get('/me', authenticate, (req, res) => ok(res, publicUser(req.user)));

router.patch('/me', authenticate, async (req, res) => {
  const data = parse(z.object({ name }), req.body);
  ok(res, publicUser(await prisma.user.update({ where: { id: req.user.id }, data })), 'Profile updated');
});

/** Small personal choices, such as a hidden first-time guide. */
router.patch('/me/settings', authenticate, async (req, res) => {
  const data = parse(z.object({ hideGuide: z.boolean() }).partial(), req.body);
  ok(res, publicUser(await prisma.user.update({ where: { id: req.user.id }, data: { settings: { ...req.user.settings, ...data } } })), 'Saved');
});

router.post('/change-password', authenticate, limiter, async (req, res) => {
  const data = parse(z.object({ currentPassword: z.string().max(72), newPassword: password }), req.body);
  if (!(await bcrypt.compare(data.currentPassword, req.user.passwordHash))) throw new HttpError(400, 'Current password is wrong');
  // Bumping tokenVersion signs out every other session.
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: { passwordHash: await bcrypt.hash(data.newPassword, 12), tokenVersion: { increment: 1 } },
  });
  setSession(res, user);
  await audit('PASSWORD_CHANGED', { userId: user.id });
  ok(res, null, 'Password changed');
});

// ---- two-step login ----
const withPassword = async (req, body) => { if (!(await bcrypt.compare(body.password, req.user.passwordHash))) throw new HttpError(400, 'The password is wrong'); };
const codeSchema = z.string().trim().min(6).max(40);

router.post('/two-factor/setup', authenticate, limiter, async (req, res) => {
  await withPassword(req, parse(z.object({ password: z.string().min(1).max(72) }), req.body));
  if (req.user.twoFactorOn) throw new HttpError(409, 'Two-step login is already on');
  const secret = newSecret();
  await prisma.user.update({ where: { id: req.user.id }, data: { twoFactorSecret: encrypt(secret), twoFactorStep: 0 } });
  ok(res, { secret, address: otpAddress(req.user.email, secret) }, 'Scan the code with your authenticator app');
});

router.post('/two-factor/enable', authenticate, limiter, async (req, res) => {
  const { code } = parse(z.object({ code: codeSchema }), req.body);
  if (req.user.twoFactorOn) throw new HttpError(409, 'Two-step login is already on');
  if (!req.user.twoFactorSecret || (await checkSecondStep(req.user, code)) !== 'code') throw new HttpError(400, 'This code is not right. Check that the clock of your phone is correct and try the next code');
  const { codes, hashes } = newRecoveryCodes();
  // Other devices have to log in again, now with a code.
  const user = await prisma.user.update({ where: { id: req.user.id }, data: { twoFactorOn: true, recoveryCodes: hashes, tokenVersion: { increment: 1 } } });
  setSession(res, user);
  await audit('TWO_STEP_ON', { userId: user.id });
  ok(res, { user: publicUser(user), recoveryCodes: codes }, 'Two-step login is on');
});

const withCode = async (req) => {
  const body = parse(z.object({ password: z.string().min(1).max(72), code: codeSchema }), req.body);
  await withPassword(req, body);
  if (!req.user.twoFactorOn) throw new HttpError(409, 'Two-step login is off');
  if (!(await checkSecondStep(req.user, body.code))) throw new HttpError(400, 'This code is not right');
};
router.post('/two-factor/disable', authenticate, limiter, async (req, res) => {
  await withCode(req);
  const user = await prisma.user.update({ where: { id: req.user.id }, data: { twoFactorOn: false, twoFactorSecret: null, recoveryCodes: [] } });
  await audit('TWO_STEP_OFF', { userId: user.id });
  ok(res, publicUser(user), 'Two-step login is off');
});
router.post('/two-factor/recovery-codes', authenticate, limiter, async (req, res) => {
  await withCode(req);
  const { codes, hashes } = newRecoveryCodes();
  await prisma.user.update({ where: { id: req.user.id }, data: { recoveryCodes: hashes } });
  ok(res, { recoveryCodes: codes }, 'New recovery codes. The old ones no longer work');
});
// For someone who lost the phone and the recovery codes. The admin must be sure who is asking.
router.post('/users/:id/two-factor/off', authenticate, requireRole('ADMIN'), async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw new HttpError(404, 'User not found');
  if (target.id === req.user.id) throw new HttpError(400, 'Switch off your own two-step login in Settings');
  await prisma.user.update({ where: { id: target.id }, data: { twoFactorOn: false, twoFactorSecret: null, recoveryCodes: [], tokenVersion: { increment: 1 } } });
  await audit('TWO_STEP_OFF', { userId: target.id, byName: req.user.name });
  ok(res, null, `Two-step login is off for ${target.name}`);
});

// ---- account events, for admins ----
router.get('/events', authenticate, requireRole('ADMIN'), async (req, res) => {
  const { page, pageSize, skip, take } = paging({ pageSize: 50, ...req.query });
  const where = { ...(typeof req.query.type === 'string' && req.query.type && { type: req.query.type }), ...(typeof req.query.userId === 'string' && req.query.userId && { userId: req.query.userId }) };
  const [total, items] = await Promise.all([prisma.auditEvent.count({ where }), prisma.auditEvent.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, include: { user: { select: { name: true, email: true } } } })]);
  ok(res, { items, total, page, pageSize });
});

router.get('/users', authenticate, requireRole('ADMIN'), async (_req, res) => {
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
  ok(res, users.map(adminUser));
});

router.patch('/users/:id/role', authenticate, requireRole('ADMIN'), async (req, res) => {
  const { role } = parse(z.object({ role: z.enum(['ADMIN', 'QA_ENGINEER', 'AUTOMATION_ENGINEER', 'VIEWER']) }), req.body);
  if (req.params.id === req.user.id) throw new HttpError(400, 'You cannot change your own role');
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw new HttpError(404, 'User not found');
  // When owner emails are configured, only they are admins: nobody else can be promoted, and owners cannot be demoted.
  if (ownerEmails().length) {
    if (role === 'ADMIN' && !isOwnerEmail(target.email)) throw new HttpError(403, 'Only the site owner emails can be admins');
    if (role !== 'ADMIN' && isOwnerEmail(target.email)) throw new HttpError(403, 'Site owner accounts are always admins');
  }
  const changed = await prisma.user.update({ where: { id: target.id }, data: { role } });
  if (role !== target.role) await audit('ROLE_CHANGED', { userId: target.id, byName: req.user.name, detail: `${target.role} to ${role}` });
  ok(res, publicUser(changed), 'Role updated');
});

// ---- Password reset ----
const RESET_TTL_MS = 60 * 60_000;
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function createResetLink(user) {
  const token = crypto.randomBytes(32).toString('hex');
  await prisma.passwordReset.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } });
  return `${config.clientOrigin}/reset-password?token=${token}`;
}

// Always answers the same way, so nobody can find out which emails are registered.
router.post('/forgot-password', limiter, async (req, res) => {
  const { email: address } = parse(z.object({ email }), req.body);
  const user = await prisma.user.findUnique({ where: { email: address } });
  if (user) {
    const link = await createResetLink(user);
    // Sent in the background: the answer never waits for the email provider (and takes the same time for unknown emails).
    sendMail({ to: user.email, subject: 'Reset your QASaathi password',
      text: `Someone asked to reset the password for ${user.email}.\n\nOpen this link within 1 hour to choose a new password:\n${link}\n\nIf this wasn't you, ignore this email.` })
      .then((sent) => { if (!sent && !config.isProd) console.log(`[dev] Password reset link for ${user.email}: ${link}`); });
  }
  ok(res, { emailConfigured: mailStatus().configured }, 'If that email is registered, a reset link has been sent.');
});

router.post('/reset-password', limiter, async (req, res) => {
  const data = parse(z.object({ token: z.string().regex(/^[a-f0-9]{64}$/, 'invalid link'), password }), req.body);
  const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(data.token) } });
  if (!reset || reset.usedAt || reset.expiresAt < new Date()) throw new HttpError(400, 'This reset link is invalid or has expired. Ask for a new one.');
  await prisma.$transaction([
    prisma.user.update({ where: { id: reset.userId }, data: { passwordHash: await bcrypt.hash(data.password, 12), tokenVersion: { increment: 1 } } }),
    prisma.passwordReset.updateMany({ where: { userId: reset.userId, usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  await audit('PASSWORD_RESET', { userId: reset.userId });
  ok(res, null, 'Password changed. You can log in now.');
});

// When email is not set up, an admin can create a one-time link and pass it on.
router.post('/users/:id/reset-link', authenticate, requireRole('ADMIN'), async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!user) throw new HttpError(404, 'User not found');
  await audit('RESET_LINK', { userId: user.id, byName: req.user.name });
  ok(res, { link: await createResetLink(user), expiresInMinutes: RESET_TTL_MS / 60_000 }, 'Reset link created');
});

export default router;
