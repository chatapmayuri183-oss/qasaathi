import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { authenticate, requireRole, setSession, COOKIE } from '../middleware/auth.js';
import crypto from 'node:crypto';
import { HttpError, ok, parse } from '../utils/http.js';
import { alertOwners, isOwnerEmail, mailStatus, ownerEmails, recordLogin, sendMail } from '../notify.js';

const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest,
  message: { success: false, message: 'Too many attempts, try again later' } });
// Login counts only failed attempts: password guessing is still blocked, people who log in successfully never are.
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest,
  message: { success: false, message: 'Too many failed login attempts. Try again in 15 minutes or reset your password.' } });

const password = z.string().min(8, 'at least 8 characters').max(72)
  .regex(/[A-Za-z]/, 'needs a letter').regex(/\d/, 'needs a number');
const email = z.email().max(200).transform((s) => s.toLowerCase());
const name = z.string().trim().min(2).max(80);

export const publicUser = ({ id, name, email, role, settings }) => ({ id, name, email, role, settings: settings || {} });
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
  alertOwners(owner ? `owner account created (${user.email})` : `new user signed up: ${user.name}`,
    [`${user.name} <${user.email}> created an account.`, `Role: ${user.role}`, owner ? 'This email is in OWNER_EMAILS, so it is an admin.' : 'If you do not recognise this, you can change their role to Viewer in User Management.']);
  ok(res, publicUser(user), 'Account created', 201);
});

router.post('/login', loginLimiter, async (req, res) => {
  const data = parse(z.object({ email, password: z.string().min(1).max(72) }), req.body);
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) throw new HttpError(401, 'Invalid email or password');
  let user2 = user;
  // Owner emails are always admins (also accounts created before OWNER_EMAILS was set).
  if (isOwnerEmail(user.email) && user.role !== 'ADMIN') user2 = await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
  setSession(res, user2);
  recordLogin(user2).catch((error) => console.error('Login record failed:', error.message));
  ok(res, publicUser(user2), 'Logged in');
});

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
  ok(res, null, 'Password changed');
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
  ok(res, publicUser(await prisma.user.update({ where: { id: target.id }, data: { role } })), 'Role updated');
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
    sendMail({ to: user.email, subject: 'Reset your TestPilot password',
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
  ok(res, null, 'Password changed. You can log in now.');
});

// When email is not set up, an admin can create a one-time link and pass it on.
router.post('/users/:id/reset-link', authenticate, requireRole('ADMIN'), async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!user) throw new HttpError(404, 'User not found');
  ok(res, { link: await createResetLink(user), expiresInMinutes: RESET_TTL_MS / 60_000 }, 'Reset link created');
});

export default router;
