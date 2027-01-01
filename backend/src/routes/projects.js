import { Router } from 'express';
import Papa from 'papaparse';
import { z } from 'zod';
import { prisma } from '../db.js';
import { projectAccess, projectRole, isOwnerOrAdmin, logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { invite, ROLE_TEXT } from './invites.js';
import { HttpError, ok, paging, parse } from '../utils/http.js';
import { audit } from '../utils/audit.js';
import { createSample } from '../utils/sample.js';
import { CLOSED_BUG } from '../utils/results.js';
import { withSubfolders } from '../utils/suites.js';

const router = Router();
const date = z.preprocess((v) => (v === '' ? null : v), z.coerce.date().nullable()).optional();
const fields = {
  name: z.string().trim().min(2).max(100),
  description: z.string().max(2000).optional(),
  type: z.string().max(40).optional(),
  environment: z.string().trim().max(40).optional(),
  // A list, or the text of the form: "QA, Staging".
  environments: z.preprocess((v) => (typeof v === 'string' ? v.split(/[,\n]/) : v), z.array(z.string().trim().max(40)).max(50)).optional(),
  status: z.enum(['ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']).optional(),
  reviewCases: z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()).optional(),
  startDate: date,
  endDate: date,
};
/** Each environment once, and always with the project's main one. Results that were saved with a removed name keep it. */
const environmentsOf = (list, main) => {
  const names = new Map();
  for (const name of [...list, main]) if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  if (names.size > 20) throw new HttpError(400, 'A project can have up to 20 environments');
  return [...names.values()];
};
const DEFAULT_ENVIRONMENTS = ['Dev', 'QA', 'Staging', 'Production'];
const checkDates = (start, end) => {
  if (start && end && end < start) throw new HttpError(400, 'End date cannot be before start date');
};

router.get('/', async (req, res) => {
  const where = req.user.role === 'ADMIN' ? {} : { members: { some: { userId: req.user.id } } };
  const list = await prisma.project.findMany({
    where, orderBy: { createdAt: 'desc' },
    include: { members: { where: { userId: req.user.id } }, _count: { select: { testCases: { where: { archivedAt: null } }, bugs: { where: { archivedAt: null } }, members: true, requirements: true, documents: true } } },
  });
  // The latest results and the open bugs, for the project cards.
  const inList = { projectId: { in: list.map((p) => p.id) }, archivedAt: null };
  const [results, open] = await Promise.all([
    prisma.testCase.groupBy({ by: ['projectId', 'status'], where: inList, _count: true }),
    prisma.bug.groupBy({ by: ['projectId'], where: { ...inList, status: { notIn: CLOSED_BUG } }, _count: true }),
  ]);
  ok(res, list.map(({ members, ...p }) => ({
    ...p, myRole: projectRole(req.user, p, members[0]), openBugs: open.find((b) => b.projectId === p.id)?._count || 0,
    statuses: Object.fromEntries(results.filter((r) => r.projectId === p.id).map((r) => [r.status, r._count])),
  })));
});

router.post('/', async (req, res) => {
  const data = parse(z.object({
    ...fields, key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,7}$/, '2-8 letters/digits, starting with a letter'),
  }), req.body);
  checkDates(data.startDate, data.endDate);
  if (await prisma.project.findUnique({ where: { key: data.key } })) throw new HttpError(409, 'Project key already in use');
  const project = await prisma.project.create({
    data: { ...data, environments: environmentsOf(data.environments || DEFAULT_ENVIRONMENTS, data.environment || 'QA'), createdById: req.user.id, members: { create: { userId: req.user.id, role: 'LEAD' } } },
  });
  req.project = project;
  await logActivity(prisma, req, `Created project ${project.name}`);
  ok(res, project, 'Project created', 201);
});

router.post('/sample', async (req, res) => {
  ok(res, await prisma.$transaction((tx) => createSample(tx, req.user), { timeout: 30_000 }), 'Sample project created', 201);
});

router.get('/:projectId', projectAccess, async (req, res) => {
  const [members, suites] = await Promise.all([
    prisma.projectMember.findMany({ where: { projectId: req.project.id }, include: { user: { select: { id: true, name: true, email: true, role: true } } } }),
    prisma.testSuite.findMany({ where: { projectId: req.project.id }, include: { _count: { select: { testCases: { where: { archivedAt: null } } } } }, orderBy: { name: 'asc' } }),
  ]);
  // Normal users never see who the site admins are, and roles are for admins only.
  const isAdmin = req.user.role === 'ADMIN';
  const visible = members.map((m) => ({ ...m.user, projectRole: projectRole(m.user, req.project, m) })).filter((u) => isAdmin || u.role !== 'ADMIN' || u.id === req.user.id)
    .map(({ role, ...u }) => (isAdmin ? { ...u, role } : u));
  const invites = isOwnerOrAdmin(req) ? await prisma.projectInvite.findMany({ where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, select: { id: true, email: true, role: true, expiresAt: true } }) : [];
  ok(res, { ...req.project, members: visible, suites, invites, myRole: req.projectRole });
});

/** Everything that happened in the project: for leads, on screen or as CSV. */
router.get('/:projectId/activity', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  const { search, userId, from, to, format } = req.query;
  const day = (v, end) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v)) ? new Date(Date.parse(v) + (end ? 86_400_000 : 0)) : undefined);
  const where = {
    projectId: req.project.id,
    ...(typeof search === 'string' && search.trim() && { message: { contains: search.trim(), mode: 'insensitive' } }),
    ...(typeof userId === 'string' && userId && { userId }),
    createdAt: { gte: day(from), lt: day(to, true) },
  };
  const list = { where, orderBy: { createdAt: 'desc' }, include: { user: { select: { name: true } } } };
  if (format === 'csv') {
    const safe = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
    const rows = (await prisma.activityLog.findMany({ ...list, take: 50_000 })).map((a) => ({ time: a.createdAt.toISOString(), person: safe(a.user.name), what: safe(a.message) }));
    return res.type('text/csv').attachment(`${req.project.key}-activity.csv`).send(`\uFEFF${Papa.unparse({ fields: ['time', 'person', 'what'], data: rows })}`);
  }
  const { page, pageSize, skip, take } = paging({ pageSize: 50, ...req.query });
  const [total, items] = await Promise.all([prisma.activityLog.count({ where }), prisma.activityLog.findMany({ ...list, skip, take })]);
  return ok(res, { items, total, page, pageSize });
});

router.patch('/:projectId', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  const data = parse(z.object(fields).partial(), req.body);
  checkDates(data.startDate ?? req.project.startDate, data.endDate ?? req.project.endDate);
  if (data.environments || data.environment) data.environments = environmentsOf(data.environments || req.project.environments, data.environment || req.project.environment);
  const project = await prisma.project.update({ where: { id: req.project.id }, data });
  await logActivity(prisma, req, 'Updated project details');
  ok(res, project, 'Project updated');
});

router.delete('/:projectId', projectAccess, async (req, res) => {
  if (req.user.role !== 'ADMIN' && req.project.createdById !== req.user.id) throw new HttpError(403, 'Only the person who created the project or an admin can delete it');
  await prisma.project.delete({ where: { id: req.project.id } });
  await audit('PROJECT_DELETED', { userId: req.user.id, detail: `${req.project.key} ${req.project.name}` });
  ok(res, null, 'Project deleted');
});

const ROLES = ['LEAD', 'TESTER', 'DEVELOPER', 'VIEWER'];
// Invitations send emails to addresses that a user typed, so nobody can use them to send spam.
const inviteLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 30, skip: () => config.isTest, keyGenerator: (req) => req.user.id, message: { success: false, message: 'You sent many invitations. Try again in an hour' } });

/** Adds a registered person at once, and invites anyone else by email. */
router.post('/:projectId/members', projectAccess, inviteLimiter, async (req, res) => {
  ownerOrAdmin(req);
  const data = parse(z.object({ email: z.email().max(200), role: z.enum(ROLES).default('TESTER') }), req.body);
  const email = data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    const sent = await invite({ project: req.project, email, role: data.role, user: req.user });
    await logActivity(prisma, req, `Invited ${email} as a ${ROLE_TEXT[data.role]}`);
    ok(res, { invited: true, ...sent }, sent.emailed ? `Invitation sent to ${email}` : 'Invitation created. Copy the link and send it yourself', 201);
    return;
  }
  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId: req.project.id, userId: user.id } },
    update: {}, create: { projectId: req.project.id, userId: user.id, role: data.role },
  });
  await logActivity(prisma, req, `Added ${user.name} to the project`);
  await notify({ userId: user.id, actorId: req.user.id, type: 'projectAdded', message: `You were added to project ${req.project.key} — ${req.project.name}`, link: '/projects' });
  ok(res, null, 'Member added', 201);
});

router.patch('/:projectId/members/:userId', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  const { role } = parse(z.object({ role: z.enum(ROLES) }), req.body);
  if (req.params.userId === req.project.createdById) throw new HttpError(400, 'The project creator always leads the project');
  const { count } = await prisma.projectMember.updateMany({ where: { projectId: req.project.id, userId: req.params.userId }, data: { role } });
  if (!count) throw new HttpError(404, 'This person is not in the project');
  const user = await prisma.user.findUnique({ where: { id: req.params.userId } });
  await logActivity(prisma, req, `Made ${user.name} a ${ROLE_TEXT[role]}`);
  ok(res, null, 'Role changed');
});

router.delete('/:projectId/invites/:inviteId', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  const { count } = await prisma.projectInvite.deleteMany({ where: { id: req.params.inviteId, projectId: req.project.id } });
  if (!count) throw new HttpError(404, 'Invitation not found');
  ok(res, null, 'Invitation taken back. Its link no longer works');
});

router.delete('/:projectId/members/:userId', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  if (req.params.userId === req.project.createdById) throw new HttpError(400, 'The project creator cannot be removed');
  await prisma.projectMember.deleteMany({ where: { projectId: req.project.id, userId: req.params.userId } });
  ok(res, null, 'Member removed');
});

const suiteFields = { name: z.string().trim().min(2).max(80), parentId: z.preprocess((v) => v || null, z.string().nullable()).optional() };
const findSuite = async (req, id = req.params.suiteId) => {
  const suite = await prisma.testSuite.findFirst({ where: { id, projectId: req.project.id } });
  if (!suite) throw new HttpError(404, 'Suite not found');
  return suite;
};
const checkFolder = async (req, { name, parentId = null }, selfId) => {
  if (parentId) await findSuite(req, parentId);
  const twin = await prisma.testSuite.findFirst({ where: { projectId: req.project.id, parentId, name: { equals: name, mode: 'insensitive' }, ...(selfId && { id: { not: selfId } }) } });
  if (twin) throw new HttpError(409, 'Suite already exists');
};

router.post('/:projectId/suites', projectAccess, async (req, res) => {
  const data = parse(z.object(suiteFields), req.body);
  await checkFolder(req, data);
  ok(res, await prisma.testSuite.create({ data: { ...data, projectId: req.project.id } }), 'Suite created', 201);
});

/** Renames a suite, or moves it into another one. */
router.patch('/:projectId/suites/:suiteId', projectAccess, async (req, res) => {
  const suite = await findSuite(req);
  const data = { name: suite.name, parentId: suite.parentId, ...parse(z.object(suiteFields).partial(), req.body) };
  if (data.parentId && (await withSubfolders(req.project.id, suite.id)).includes(data.parentId)) throw new HttpError(400, 'A suite cannot be moved into itself');
  await checkFolder(req, data, suite.id);
  ok(res, await prisma.testSuite.update({ where: { id: suite.id }, data }), 'Suite saved');
});

router.delete('/:projectId/suites/:suiteId', projectAccess, async (req, res) => {
  // What was inside moves one level up.
  const suite = await findSuite(req);
  await prisma.$transaction([
    prisma.testSuite.updateMany({ where: { parentId: suite.id }, data: { parentId: suite.parentId } }),
    prisma.testCase.updateMany({ where: { suiteId: suite.id }, data: { suiteId: suite.parentId } }),
    prisma.testSuite.delete({ where: { id: suite.id } }),
  ]);
  ok(res, null, 'Suite deleted');
});

export default router;
