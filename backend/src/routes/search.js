// The search box at the top: finds requirements, test cases, test runs and bugs by ID or words, only in the user's own projects.
import { Router } from 'express';
import { prisma } from '../db.js';
import { ok } from '../utils/http.js';

const router = Router();
const TAKE = 6;

router.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q.length < 2) return ok(res, []);
  const project = req.user.role === 'ADMIN' ? {} : { members: { some: { userId: req.user.id } } };
  // Every word must be found, in the ID or in the title.
  const match = (fields) => ({ AND: q.split(/\s+/).slice(0, 6).map((w) => ({ OR: fields.map((f) => ({ [f]: { contains: w, mode: 'insensitive' } })) })) });
  const find = (model, type, path, fields, where = {}) => model.findMany({
    where: { project, ...where, ...match(fields) }, take: TAKE, orderBy: { createdAt: 'desc' },
    select: { code: true, [fields[1]]: true, project: { select: { key: true } }, ...(!['Test run', 'Session'].includes(type) && { status: true }) },
  }).then((rows) => rows.map((r) => ({ type, code: r.code, title: r[fields[1]], status: r.status || null, project: r.project.key, link: `/${path}/${r.code}` })));
  const lists = await Promise.all([
    find(prisma.testCase, 'Test case', 'test-cases', ['code', 'title', 'module'], { archivedAt: null }),
    find(prisma.bug, 'Bug', 'bugs', ['code', 'title', 'module'], { archivedAt: null }),
    find(prisma.requirement, 'Requirement', 'requirements', ['code', 'title', 'module']),
    find(prisma.testRun, 'Test run', 'test-runs', ['code', 'name', 'build']),
    find(prisma.exploreSession, 'Session', 'sessions', ['code', 'charter', 'area']),
  ]);
  const exact = (r) => (r.code.toLowerCase() === q.toLowerCase() ? 0 : 1);
  return ok(res, lists.flat().sort((a, b) => exact(a) - exact(b)));
});

export default router;
