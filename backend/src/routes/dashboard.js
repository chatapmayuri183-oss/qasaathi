import { Router } from 'express';
import { prisma } from '../db.js';
import { ok } from '../utils/http.js';
import { projectAccess } from '../middleware/auth.js';
import { readiness, shipCheck } from '../utils/readiness.js';
import { CLOSED_BUG } from '../utils/results.js';
import { countsByRun } from './runs.js';

const router = Router();
const toMap = (rows, field) => Object.fromEntries(rows.map((r) => [r[field], r._count]));
/** The projects this person may see; `projectId` narrows the totals to one of them. */
const scopeOf = (req) => ({
  ...(req.user.role !== 'ADMIN' && { members: { some: { userId: req.user.id } } }),
  ...(typeof req.query.projectId === 'string' && req.query.projectId && { id: req.query.projectId }),
});

router.get('/', async (req, res) => {
  const scope = scopeOf(req);
  const inScope = { project: scope };
  const active = { ...inScope, archivedAt: null }; // archived test cases and bugs are not counted
  const [projects, byStatus, bySeverity, openBugs, apiRuns, activities, perProject, releases, openRuns] = await Promise.all([
    prisma.project.findMany({ where: scope, select: { id: true, key: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.testCase.groupBy({ by: ['status'], where: active, _count: true }),
    prisma.bug.groupBy({ by: ['severity'], where: { ...active, status: { notIn: CLOSED_BUG } }, _count: true }),
    prisma.bug.count({ where: { ...active, status: { notIn: CLOSED_BUG } } }),
    prisma.apiExecution.groupBy({ by: ['passed'], where: inScope, _count: true }),
    prisma.activityLog.findMany({ where: inScope, orderBy: { createdAt: 'desc' }, take: 10,
      include: { user: { select: { name: true } }, project: { select: { key: true } } } }),
    prisma.testCase.groupBy({ by: ['projectId', 'status'], where: active, _count: true }),
    // Releases being tested now: the nearest planned date first.
    prisma.release.findMany({ where: { ...inScope, status: 'TESTING' }, orderBy: [{ targetDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }], take: 4, include: { project: { select: { key: true } } } }),
    prisma.testRun.findMany({ where: { ...inScope, state: 'OPEN', releaseId: null }, orderBy: { createdAt: 'desc' }, take: 4, select: { id: true, code: true, name: true, build: true, project: { select: { key: true } } } }),
  ]);
  const statuses = toMap(byStatus, 'status');
  const runCounts = await countsByRun(openRuns.map((r) => r.id));
  ok(res, {
    totals: {
      projects: projects.length,
      testCases: byStatus.reduce((sum, r) => sum + r._count, 0),
      passed: statuses.PASSED || 0, failed: statuses.FAILED || 0, blocked: statuses.BLOCKED || 0, notRun: statuses.NOT_RUN || 0,
      openBugs,
    },
    statuses,
    severities: toMap(bySeverity, 'severity'),
    api: { passed: apiRuns.find((r) => r.passed)?._count || 0, failed: apiRuns.find((r) => !r.passed)?._count || 0 },
    projects: projects.map((p) => ({ ...p, statuses: toMap(perProject.filter((r) => r.projectId === p.id), 'status') })),
    releases: await Promise.all(releases.map(async (r) => {
      const { ready, started, counts, total, checks, decision } = await readiness(r);
      return { id: r.id, name: r.name, targetDate: r.targetDate, project: r.project.key, ready, started, counts, total, decision, missing: checks.filter((c) => !c.ok).map((c) => c.label) };
    })),
    openRuns: openRuns.map((r) => ({ ...r, counts: runCounts[r.id] })),
    activities,
  });
});

/** Is this project safe to ship? Works for a project that has no release yet, too. */
router.get('/ship/:projectId', projectAccess, async (req, res) => ok(res, await shipCheck(req.project.id)));

/** What this person has to do now: tests to run, bugs to work on, and fixes to check. Always across all their projects. */
router.get('/my-work', async (req, res) => {
  const me = req.user.id;
  const project = { ...(req.user.role !== 'ADMIN' && { members: { some: { userId: me } } }), status: { not: 'ARCHIVED' } };
  const bug = { select: { code: true, title: true, severity: true, priority: true, status: true, testCase: { select: { code: true, archivedAt: true } }, project: { select: { key: true } } }, orderBy: [{ severity: 'asc' }, { updatedAt: 'desc' }], take: 20 };
  const [items, bugs, retest, reviews] = await Promise.all([
    prisma.testRunItem.groupBy({ by: ['runId', 'status'], where: { assigneeId: me, run: { state: 'OPEN', project } }, _count: true }),
    prisma.bug.findMany({ ...bug, where: { assigneeId: me, archivedAt: null, project, status: { in: ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'] } } }),
    prisma.bug.findMany({ ...bug, where: { createdById: me, archivedAt: null, project, status: { in: ['FIXED', 'RETEST'] } } }),
    prisma.testCase.findMany({ where: { reviewerId: me, reviewState: 'IN_REVIEW', archivedAt: null, project: { ...project, reviewCases: true } }, orderBy: { updatedAt: 'asc' }, take: 50, select: { code: true, title: true, project: { select: { key: true } } } }),
  ]);
  const left = Object.fromEntries(items.filter((i) => i.status === 'NOT_RUN').map((i) => [i.runId, i._count]));
  const runs = await prisma.testRun.findMany({ where: { id: { in: Object.keys(left) } }, orderBy: { createdAt: 'asc' }, select: { id: true, code: true, name: true, build: true, project: { select: { key: true } } } });
  ok(res, {
    runs: runs.map((r) => ({ ...r, left: left[r.id], total: items.filter((i) => i.runId === r.id).reduce((n, i) => n + i._count, 0) })),
    bugs, retest, reviews,
  });
});

/** Which first steps this person has already taken, for the first-time guide. */
router.get('/guide', async (req, res) => {
  const me = req.user.id;
  const [projects, cases, runs, results, bugs, others] = await Promise.all([
    prisma.project.count({ where: { members: { some: { userId: me } } } }),
    prisma.testCase.count({ where: { createdById: me } }),
    prisma.testRun.count({ where: { createdById: me } }),
    prisma.testExecution.count({ where: { executedById: me } }),
    prisma.bug.count({ where: { createdById: me } }),
    prisma.projectMember.count({ where: { project: { createdById: me }, userId: { not: me } } }),
  ]);
  ok(res, { project: projects > 0, cases: cases > 0, run: runs > 0, result: results > 0, bug: bugs > 0, team: others > 0 });
});

export default router;
