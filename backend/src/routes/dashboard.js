import { Router } from 'express';
import { prisma } from '../db.js';
import { ok } from '../utils/http.js';

const router = Router();
const toMap = (rows, field) => Object.fromEntries(rows.map((r) => [r[field], r._count]));

router.get('/', async (req, res) => {
  const scope = req.user.role === 'ADMIN' ? {} : { members: { some: { userId: req.user.id } } };
  const inScope = { project: scope };
  const active = { ...inScope, archivedAt: null }; // archived test cases and bugs are not counted
  const [projects, byStatus, bySeverity, openBugs, apiRuns, activities] = await Promise.all([
    prisma.project.findMany({ where: scope, select: { id: true, key: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.testCase.groupBy({ by: ['status'], where: active, _count: true }),
    prisma.bug.groupBy({ by: ['severity'], where: { ...active, status: { notIn: ['VERIFIED', 'CLOSED'] } }, _count: true }),
    prisma.bug.count({ where: { ...active, status: { notIn: ['VERIFIED', 'CLOSED'] } } }),
    prisma.apiExecution.groupBy({ by: ['passed'], where: inScope, _count: true }),
    prisma.activityLog.findMany({ where: inScope, orderBy: { createdAt: 'desc' }, take: 10,
      include: { user: { select: { name: true } }, project: { select: { key: true } } } }),
  ]);
  const perProject = await prisma.testCase.groupBy({ by: ['projectId', 'status'], where: active, _count: true });
  const statuses = toMap(byStatus, 'status');
  ok(res, {
    totals: {
      projects: projects.length,
      testCases: byStatus.reduce((sum, r) => sum + r._count, 0),
      passed: statuses.PASSED || 0, failed: statuses.FAILED || 0, blocked: statuses.BLOCKED || 0,
      openBugs,
    },
    statuses,
    severities: toMap(bySeverity, 'severity'),
    api: { passed: apiRuns.find((r) => r.passed)?._count || 0, failed: apiRuns.find((r) => !r.passed)?._count || 0 },
    projects: projects.map((p) => ({ ...p, statuses: toMap(perProject.filter((r) => r.projectId === p.id), 'status') })),
    activities,
  });
});

export default router;
