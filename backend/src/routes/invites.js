// The page behind an invitation link. The link itself proves that the person owns the invited email address.
import crypto from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { authenticate } from '../middleware/auth.js';
import { notify, sendMail } from '../notify.js';
import { HttpError, ok } from '../utils/http.js';

const DAYS = 14;
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
export const ROLE_TEXT = { LEAD: 'lead', TESTER: 'tester', DEVELOPER: 'developer', VIEWER: 'viewer' };

/** Creates (or renews) an invitation and emails it. The link is returned once, so it can also be sent by hand. */
export async function invite({ project, email, role, user }) {
  const token = crypto.randomBytes(24).toString('hex');
  const data = { role, tokenHash: hash(token), invitedById: user.id, expiresAt: new Date(Date.now() + DAYS * 86_400_000) };
  await prisma.projectInvite.upsert({ where: { projectId_email: { projectId: project.id, email } }, update: data, create: { ...data, projectId: project.id, email } });
  const link = `${config.clientOrigin}/invite/${token}`;
  const emailed = await sendMail({ to: email, subject: `You are invited to the project ${project.name} on Plimsure`,
    text: `You are invited to join the project "${project.name}" (${project.key}) on Plimsure as a ${ROLE_TEXT[role]}.\n\nPlimsure is where the team keeps its test cases, test runs and bugs.\n\nOpen this link within ${DAYS} days to join:\n${link}\n\nIf you did not expect this, ignore this email.` });
  return { link, emailed };
}

const router = Router();
router.use(rateLimit({ windowMs: 15 * 60_000, limit: 60, skip: () => config.isTest, message: { success: false, message: 'Too many attempts, try again later' } }));

const find = async (token) => {
  const found = /^[a-f0-9]{48}$/.test(token) && await prisma.projectInvite.findUnique({ where: { tokenHash: hash(token) }, include: { project: true } });
  if (!found || found.expiresAt < new Date()) throw new HttpError(404, 'This invitation is no longer valid. Ask for a new one');
  return found;
};

router.get('/:token', async (req, res) => {
  const { project, email, role } = await find(req.params.token);
  const registered = !!(await prisma.user.findUnique({ where: { email }, select: { id: true } }));
  ok(res, { project: { key: project.key, name: project.name }, email, role, registered });
});

router.post('/:token/accept', authenticate, async (req, res) => {
  const found = await find(req.params.token);
  if (found.email !== req.user.email) throw new HttpError(403, `This invitation is for ${found.email}. Log out, then log in with that email`);
  const { projectId } = found;
  await prisma.$transaction([
    prisma.projectMember.upsert({ where: { projectId_userId: { projectId, userId: req.user.id } }, update: {}, create: { projectId, userId: req.user.id, role: found.role } }),
    prisma.projectInvite.delete({ where: { id: found.id } }),
    prisma.activityLog.create({ data: { projectId, userId: req.user.id, message: `Joined the project as a ${ROLE_TEXT[found.role]}` } }),
  ]);
  await notify({ userId: found.invitedById, actorId: req.user.id, type: 'projectAdded', message: `${req.user.name} joined ${found.project.key} — ${found.project.name}`, link: '/projects' });
  ok(res, { projectId, key: found.project.key }, `You joined ${found.project.name}`);
});

export default router;
