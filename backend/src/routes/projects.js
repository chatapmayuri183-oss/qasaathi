import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { projectAccess, logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { createSample } from '../utils/sample.js';
import { withSubfolders } from '../utils/suites.js';

const router = Router();
const date = z.preprocess((v) => (v === '' ? null : v), z.coerce.date().nullable()).optional();
const fields = {
  name: z.string().trim().min(2).max(100),
  description: z.string().max(2000).optional(),
  type: z.string().max(40).optional(),
  environment: z.string().max(40).optional(),
  status: z.enum(['ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']).optional(),
  startDate: date,
  endDate: date,
};
const checkDates = (start, end) => {
  if (start && end && end < start) throw new HttpError(400, 'End date cannot be before start date');
};

router.get('/', async (req, res) => {
  const where = req.user.role === 'ADMIN' ? {} : { members: { some: { userId: req.user.id } } };
  ok(res, await prisma.project.findMany({
    where, orderBy: { createdAt: 'desc' },
    include: { _count: { select: { testCases: { where: { archivedAt: null } }, bugs: { where: { archivedAt: null } }, members: true } } },
  }));
});

router.post('/', async (req, res) => {
  const data = parse(z.object({
    ...fields, key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,7}$/, '2-8 letters/digits, starting with a letter'),
  }), req.body);
  checkDates(data.startDate, data.endDate);
  if (await prisma.project.findUnique({ where: { key: data.key } })) throw new HttpError(409, 'Project key already in use');
  const project = await prisma.project.create({
    data: { ...data, createdById: req.user.id, members: { create: { userId: req.user.id } } },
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
  const visible = members.map((m) => m.user).filter((u) => isAdmin || u.role !== 'ADMIN' || u.id === req.user.id)
    .map(({ role, ...u }) => (isAdmin ? { ...u, role } : u));
  ok(res, { ...req.project, members: visible, suites });
});

router.patch('/:projectId', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  const data = parse(z.object(fields).partial(), req.body);
  checkDates(data.startDate ?? req.project.startDate, data.endDate ?? req.project.endDate);
  const project = await prisma.project.update({ where: { id: req.project.id }, data });
  await logActivity(prisma, req, 'Updated project details');
  ok(res, project, 'Project updated');
});

router.delete('/:projectId', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  await prisma.project.delete({ where: { id: req.project.id } });
  ok(res, null, 'Project deleted');
});

router.post('/:projectId/members', projectAccess, async (req, res) => {
  ownerOrAdmin(req);
  const { email } = parse(z.object({ email: z.email() }), req.body);
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) throw new HttpError(404, 'No registered user with that email');
  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId: req.project.id, userId: user.id } },
    update: {}, create: { projectId: req.project.id, userId: user.id },
  });
  await logActivity(prisma, req, `Added ${user.name} to the project`);
  await notify({ userId: user.id, actorId: req.user.id, type: 'projectAdded', message: `You were added to project ${req.project.key} — ${req.project.name}`, link: '/projects' });
  ok(res, null, 'Member added', 201);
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
