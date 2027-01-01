import { Router } from 'express';
import Papa from 'papaparse';
import { prisma } from '../db.js';
import { unstableTests } from '../utils/unstable.js';
import { loadRtm } from './requirements.js';
import { HttpError, ok } from '../utils/http.js';

const router = Router({ mergeParams: true });
const OPEN = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'REOPENED'];
const DAY = 86_400_000;

const rangeOf = (query) => {
  const days = ['7', '30', '90'].includes(query.days) ? Number(query.days) : query.days === 'all' ? null : 30;
  return { days, since: days ? new Date(Date.now() - days * DAY) : null };
};
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
function daysBetween(since, until = new Date()) {
  const out = [];
  for (let t = new Date(dayKey(since)).getTime(); t <= until.getTime(); t += DAY) out.push(dayKey(t));
  return out;
}
const toMap = (rows, key) => Object.fromEntries(rows.map((r) => [r[key], r._count]));
const total = (map) => Object.values(map).reduce((a, b) => a + b, 0);
const STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'NOT_RUN', 'SKIPPED'];

/** All totals are worked out by the database, so a project with a very long history stays fast and nothing is cut off. */
export async function buildReport(project, query) {
  const { days, since } = rangeOf(query);
  const projectId = project.id;
  const from = since || new Date(0);
  const live = { projectId, archivedAt: null };
  // Duplicates and reports that were no bug say nothing about what testing missed.
  const realBugs = { ...live, OR: [{ resolution: null }, { resolution: { notIn: ['DUPLICATE', 'NOT_A_BUG'] } }], ...(since && { createdAt: { gte: since } }) };
  const openBugs = { ...live, status: { in: OPEN } };
  const results = { testCase: { projectId }, ...(since && { executedAt: { gte: since } }) };

  const [byModule, byPriority, byType, runsByStatus, perDay, topFailing, testers, bugStatus, bugModule, openSeverity, openPriority, createdInRange, closedInRange, age, oldest, api, endpoints, rtm, unstable, missed, realTotal, byEnvironment] = await Promise.all([
    prisma.testCase.groupBy({ by: ['module', 'status'], where: live, _count: true }),
    prisma.testCase.groupBy({ by: ['priority'], where: live, _count: true }),
    prisma.testCase.groupBy({ by: ['type'], where: live, _count: true }),
    prisma.testExecution.groupBy({ by: ['status'], where: results, _count: true }),
    prisma.$queryRaw`SELECT to_char(e."executedAt", 'YYYY-MM-DD') AS date, e.status::text AS status, count(*)::int AS n
      FROM "TestExecution" e JOIN "TestCase" t ON t.id = e."testCaseId" WHERE t."projectId" = ${projectId} AND e."executedAt" >= ${from} GROUP BY 1, 2 ORDER BY 1`,
    prisma.$queryRaw`SELECT t.code, t.title, t.module, t.status::text AS status, count(*)::int AS failures
      FROM "TestExecution" e JOIN "TestCase" t ON t.id = e."testCaseId" WHERE t."projectId" = ${projectId} AND t."archivedAt" IS NULL AND e.status = 'FAILED' AND e."executedAt" >= ${from}
      GROUP BY t.id ORDER BY failures DESC, t.code LIMIT 10`,
    prisma.testExecution.groupBy({ by: ['executedById'], where: results, _count: true }),
    prisma.bug.groupBy({ by: ['status'], where: live, _count: true }),
    prisma.bug.groupBy({ by: ['module'], where: live, _count: true }),
    prisma.bug.groupBy({ by: ['severity'], where: openBugs, _count: true }),
    prisma.bug.groupBy({ by: ['priority'], where: openBugs, _count: true }),
    prisma.bug.count({ where: { ...live, ...(since && { createdAt: { gte: since } }) } }),
    prisma.bug.count({ where: { ...live, status: { in: ['VERIFIED', 'CLOSED'] }, ...(since && { updatedAt: { gte: since } }) } }),
    prisma.$queryRaw`SELECT coalesce(avg(extract(epoch FROM (now() AT TIME ZONE 'UTC') - "createdAt")) / 86400, 0)::float AS days
      FROM "Bug" WHERE "projectId" = ${projectId} AND "archivedAt" IS NULL AND status NOT IN ('VERIFIED', 'CLOSED')`,
    prisma.bug.findMany({ where: openBugs, orderBy: { createdAt: 'asc' }, take: 5, select: { code: true, title: true, severity: true, status: true, createdAt: true, assignee: { select: { name: true } } } }),
    prisma.$queryRaw`SELECT count(*)::int AS runs, count(*) FILTER (WHERE passed)::int AS passed, coalesce(round(avg("durationMs")), 0)::int AS avg,
      coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY "durationMs"), 0)::int AS p95 FROM "ApiExecution" WHERE "projectId" = ${projectId} AND "createdAt" >= ${from}`,
    // host/path without the protocol and without what follows "?".
    prisma.$queryRaw`SELECT method || ' ' || regexp_replace(split_part(split_part(url, '#', 1), '?', 1), '^https?://', '') AS endpoint, count(*)::int AS runs,
      count(*) FILTER (WHERE passed)::int AS passed, round(avg("durationMs"))::int AS "avgMs", percentile_disc(0.95) WITHIN GROUP (ORDER BY "durationMs")::int AS "p95Ms"
      FROM "ApiExecution" WHERE "projectId" = ${projectId} AND "createdAt" >= ${from} GROUP BY 1 ORDER BY "avgMs" DESC LIMIT 15`,
    loadRtm(projectId),
    unstableTests(projectId),
    prisma.bug.groupBy({ by: ['missedReason'], where: { ...realBugs, foundBy: 'CUSTOMER' }, _count: true }),
    prisma.bug.count({ where: realBugs }),
    prisma.testExecution.groupBy({ by: ['environment', 'status'], where: results, _count: true }),
  ]);

  // ---- Test execution ----
  const NONE = '(no module)';
  const modules = {};
  const statusNow = {};
  for (const r of byModule) {
    const m = (modules[r.module || NONE] ||= { module: r.module || NONE, total: 0, PASSED: 0, FAILED: 0, BLOCKED: 0, NOT_RUN: 0, SKIPPED: 0, bugs: 0 });
    m.total += r._count; m[r.status] += r._count;
    statusNow[r.status] = (statusNow[r.status] || 0) + r._count;
  }
  for (const b of bugModule) { const m = modules[b.module || NONE]; if (m) m.bugs += b._count; }
  const totalCases = total(statusNow);
  const executed = totalCases - (statusNow.NOT_RUN || 0);
  const trend = daysBetween(since || perDay[0]?.date || new Date()).map((date) => ({ date, PASSED: 0, FAILED: 0, BLOCKED: 0, SKIPPED: 0 }));
  const trendIndex = Object.fromEntries(trend.map((t, i) => [t.date, i]));
  for (const r of perDay) { const i = trendIndex[r.date]; if (i !== undefined && STATUSES.includes(r.status)) trend[i][r.status] += r.n; }
  const names = Object.fromEntries((await prisma.user.findMany({ where: { id: { in: testers.map((t) => t.executedById) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const byTester = testers.map((t) => ({ name: names[t.executedById], runs: t._count })).sort((a, b) => b.runs - a.runs);
  const byStatus = toMap(bugStatus, 'status');
  const open = OPEN.reduce((n, s) => n + (byStatus[s] || 0), 0);
  const missedTotal = missed.reduce((n, r) => n + r._count, 0);
  const environments = {};
  for (const r of byEnvironment) {
    const e = (environments[r.environment || ''] ||= { environment: r.environment || 'Not set', total: 0, PASSED: 0, FAILED: 0, BLOCKED: 0, SKIPPED: 0 });
    e.total += r._count; e[r.status] = (e[r.status] || 0) + r._count;
  }
  const now = Date.now();
  const [apiTotals] = api;

  return {
    project: { key: project.key, name: project.name },
    range: { days, since, generatedAt: new Date() },
    execution: {
      totalCases, executed, executionPercent: pct(executed, totalCases),
      passRate: pct(statusNow.PASSED || 0, executed), statusNow,
      runsInRange: total(toMap(runsByStatus, 'status')), runsByStatus: toMap(runsByStatus, 'status'),
      trend, byModule: Object.values(modules).sort((a, b) => b.total - a.total),
      byPriority: toMap(byPriority, 'priority'), byType: toMap(byType, 'type'), topFailing, byTester, unstable,
      byEnvironment: Object.values(environments).sort((a, b) => b.total - a.total).map((e) => ({ ...e, passRate: pct(e.PASSED, e.total) })),
    },
    defects: {
      // Defect leakage: of the real bugs reported in this period, the share that a customer found first.
      leakage: { customer: missedTotal, total: realTotal, percent: realTotal ? pct(missedTotal, realTotal) : null },
      missed: { total: missedTotal, byReason: Object.fromEntries(missed.map((r) => [r.missedReason || 'UNKNOWN', r._count])) },
      total: total(byStatus), open, createdInRange, closedInRange,
      bySeverityOpen: toMap(openSeverity, 'severity'), byStatus, byPriorityOpen: toMap(openPriority, 'priority'),
      avgOpenAgeDays: Math.round(age[0].days * 10) / 10,
      oldestOpen: oldest.map((b) => ({ code: b.code, title: b.title, severity: b.severity, status: b.status, ageDays: Math.floor((now - b.createdAt) / DAY), assignee: b.assignee?.name || null })),
      defectDensity: Object.values(modules).filter((m) => m.total).map((m) => ({ module: m.module, bugs: m.bugs, testCases: m.total, perTenTests: Math.round((m.bugs / m.total) * 100) / 10 })).sort((a, b) => b.perTenTests - a.perTenTests),
    },
    api: {
      runs: apiTotals.runs, passRate: pct(apiTotals.passed, apiTotals.runs), avgMs: apiTotals.avg, p95Ms: apiTotals.p95,
      endpoints: endpoints.map(({ passed, ...e }) => ({ ...e, passRate: pct(passed, e.runs) })),
    },
    coverage: { ...rtm.summary, uncoveredRequirements: rtm.rows.filter((r) => r.status !== 'OBSOLETE' && r.coverage === 'UNCOVERED').map((r) => ({ code: r.code, title: r.title, priority: r.priority })),
      failingRequirements: rtm.rows.filter((r) => r.coverage === 'FAILING').map((r) => ({ code: r.code, title: r.title, priority: r.priority })) },
  };
}

router.get('/', async (req, res) => ok(res, await buildReport(req.project, req.query)));

const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

// Raw rows for spreadsheets. type: executions | defects | api | coverage
router.get('/export', async (req, res) => {
  const { since } = rangeOf(req.query);
  const projectId = req.project.id;
  let rows;
  switch (req.query.type) {
    case 'executions':
      rows = (await prisma.testExecution.findMany({ where: { testCase: { projectId }, ...(since && { executedAt: { gte: since } }) }, orderBy: { executedAt: 'desc' },
        include: { testCase: { select: { code: true, title: true, module: true, priority: true } }, executedBy: { select: { name: true } }, run: { select: { code: true } } } }))
        .map((e) => ({ executedAt: e.executedAt.toISOString(), testCase: e.testCase.code, title: e.testCase.title, module: e.testCase.module, priority: e.testCase.priority, status: e.status, executedBy: e.executedBy.name, actualResult: e.actualResult, build: e.build, environment: e.environment, run: e.run?.code || '' }));
      break;
    case 'defects':
      rows = (await prisma.bug.findMany({ where: { projectId, archivedAt: null }, orderBy: { createdAt: 'desc' }, include: { assignee: { select: { name: true } }, testCase: { select: { code: true } } } }))
        .map((b) => ({ bug: b.code, title: b.title, severity: b.severity, priority: b.priority, status: b.status, module: b.module, assignee: b.assignee?.name || '', foundBy: b.testCase?.code || '', foundIn: b.foundBy === 'CUSTOMER' ? 'By a customer' : 'In testing', createdAt: b.createdAt.toISOString(), updatedAt: b.updatedAt.toISOString() }));
      break;
    case 'api':
      rows = (await prisma.apiExecution.findMany({ where: { projectId, ...(since && { createdAt: { gte: since } }) }, orderBy: { createdAt: 'desc' } }))
        .map((a) => ({ time: a.createdAt.toISOString(), method: a.method, url: a.url, statusCode: a.statusCode ?? '', durationMs: a.durationMs, passed: a.passed, checks: `${a.passedChecks}/${a.totalChecks}`, error: a.error || '' }));
      break;
    case 'coverage':
      rows = (await loadRtm(projectId)).rows.map((r) => ({ requirement: r.code, title: r.title, priority: r.priority, risk: r.risk, status: r.status, coverage: r.coverage, testCases: r.testCases.map((t) => `${t.code} (${t.status})`).join('; ') }));
      break;
    default: throw new HttpError(400, 'type must be executions, defects, api or coverage');
  }
  const data = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, safe(v)])));
  res.type('text/csv').attachment(`${req.project.key}-${req.query.type}-report.csv`).send(`\uFEFF${Papa.unparse(data.length ? data : [{ note: 'No data in this period' }])}`);
});

export default router;
