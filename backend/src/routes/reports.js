import { Router } from 'express';
import Papa from 'papaparse';
import { prisma } from '../db.js';
import { loadRtm } from './requirements.js';
import { HttpError, ok } from '../utils/http.js';

const router = Router({ mergeParams: true });
const OPEN = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'REOPENED'];
const DAY = 86_400_000;

const rangeOf = (query) => {
  const days = ['7', '30', '90'].includes(query.days) ? Number(query.days) : query.days === 'all' ? null : 30;
  return { days, since: days ? new Date(Date.now() - days * DAY) : null };
};
const countBy = (items, key) => items.reduce((acc, x) => { const k = typeof key === 'function' ? key(x) : x[key]; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
function daysBetween(since, until = new Date()) {
  const out = [];
  for (let t = new Date(dayKey(since)).getTime(); t <= until.getTime(); t += DAY) out.push(dayKey(t));
  return out;
}

export async function buildReport(project, query) {
  const { days, since } = rangeOf(query);
  const projectId = project.id;
  const inRange = (field) => (since ? { [field]: { gte: since } } : {});

  const [cases, executions, bugs, apiRuns, rtm] = await Promise.all([
    prisma.testCase.findMany({ where: { projectId, archivedAt: null }, select: { id: true, code: true, title: true, module: true, type: true, priority: true, status: true } }),
    prisma.testExecution.findMany({ where: { testCase: { projectId }, ...inRange('executedAt') }, orderBy: { executedAt: 'asc' }, take: 20_000,
      select: { status: true, executedAt: true, testCaseId: true, executedBy: { select: { name: true } } } }),
    prisma.bug.findMany({ where: { projectId, archivedAt: null }, select: { code: true, title: true, severity: true, priority: true, status: true, module: true, createdAt: true, updatedAt: true, assignee: { select: { name: true } } } }),
    prisma.apiExecution.findMany({ where: { projectId, ...inRange('createdAt') }, orderBy: { createdAt: 'asc' }, take: 20_000,
      select: { method: true, url: true, statusCode: true, durationMs: true, passed: true, createdAt: true } }),
    loadRtm(projectId),
  ]);
  const caseById = Object.fromEntries(cases.map((c) => [c.id, c]));

  // ---- Test execution ----
  const statusNow = countBy(cases, 'status');
  const executed = cases.filter((c) => c.status !== 'NOT_RUN').length;
  const firstDay = since || executions[0]?.executedAt || new Date();
  const trend = daysBetween(firstDay).map((date) => ({ date, PASSED: 0, FAILED: 0, BLOCKED: 0, SKIPPED: 0 }));
  const trendIndex = Object.fromEntries(trend.map((t, i) => [t.date, i]));
  for (const e of executions) { const i = trendIndex[dayKey(e.executedAt)]; if (i !== undefined) trend[i][e.status] += 1; }

  const modules = {};
  for (const c of cases) {
    const m = (modules[c.module || '(no module)'] ||= { module: c.module || '(no module)', total: 0, PASSED: 0, FAILED: 0, BLOCKED: 0, NOT_RUN: 0, SKIPPED: 0, bugs: 0 });
    m.total += 1; m[c.status] += 1;
  }
  const failuresByCase = countBy(executions.filter((e) => e.status === 'FAILED'), 'testCaseId');
  const topFailing = Object.entries(failuresByCase).filter(([id]) => caseById[id]).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([id, failures]) => ({ code: caseById[id]?.code, title: caseById[id]?.title, module: caseById[id]?.module, failures, status: caseById[id]?.status }));
  const byTester = Object.entries(countBy(executions, (e) => e.executedBy.name)).map(([name, runs]) => ({ name, runs })).sort((a, b) => b.runs - a.runs);

  // ---- Defects ----
  const open = bugs.filter((b) => OPEN.includes(b.status));
  for (const b of bugs) { const m = modules[b.module || '(no module)']; if (m) m.bugs += 1; }
  const now = Date.now();
  const ageDays = open.map((b) => (now - new Date(b.createdAt).getTime()) / DAY);
  const created = since ? bugs.filter((b) => b.createdAt >= since) : bugs;
  const closedInRange = bugs.filter((b) => ['VERIFIED', 'CLOSED'].includes(b.status) && (!since || b.updatedAt >= since));

  // ---- API ----
  const durations = apiRuns.map((r) => r.durationMs);
  const endpoints = {};
  for (const r of apiRuns) {
    let path;
    try { const u = new URL(r.url); path = `${u.host}${u.pathname}`; } catch { path = r.url; }
    const e = (endpoints[`${r.method} ${path}`] ||= { endpoint: `${r.method} ${path}`, runs: 0, passed: 0, durations: [] });
    e.runs += 1; if (r.passed) e.passed += 1; e.durations.push(r.durationMs);
  }
  const endpointRows = Object.values(endpoints).map((e) => ({
    endpoint: e.endpoint, runs: e.runs, passRate: pct(e.passed, e.runs),
    avgMs: Math.round(e.durations.reduce((a, b) => a + b, 0) / e.runs), p95Ms: percentile(e.durations, 95),
  })).sort((a, b) => b.avgMs - a.avgMs);

  return {
    project: { key: project.key, name: project.name },
    range: { days, since, generatedAt: new Date() },
    execution: {
      totalCases: cases.length, executed, executionPercent: pct(executed, cases.length),
      passRate: pct(statusNow.PASSED || 0, executed), statusNow,
      runsInRange: executions.length, runsByStatus: countBy(executions, 'status'),
      trend, byModule: Object.values(modules).sort((a, b) => b.total - a.total),
      byPriority: countBy(cases, 'priority'), byType: countBy(cases, 'type'), topFailing, byTester,
    },
    defects: {
      total: bugs.length, open: open.length, createdInRange: created.length, closedInRange: closedInRange.length,
      bySeverityOpen: countBy(open, 'severity'), byStatus: countBy(bugs, 'status'), byPriorityOpen: countBy(open, 'priority'),
      avgOpenAgeDays: ageDays.length ? Math.round((ageDays.reduce((a, b) => a + b, 0) / ageDays.length) * 10) / 10 : 0,
      oldestOpen: open.sort((a, b) => a.createdAt - b.createdAt).slice(0, 5).map((b) => ({ code: b.code, title: b.title, severity: b.severity, status: b.status, ageDays: Math.floor((now - b.createdAt) / DAY), assignee: b.assignee?.name || null })),
      defectDensity: Object.values(modules).filter((m) => m.total).map((m) => ({ module: m.module, bugs: m.bugs, testCases: m.total, perTenTests: Math.round((m.bugs / m.total) * 100) / 10 })).sort((a, b) => b.perTenTests - a.perTenTests),
    },
    api: {
      runs: apiRuns.length, passRate: pct(apiRuns.filter((r) => r.passed).length, apiRuns.length),
      avgMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0,
      p95Ms: percentile(durations, 95), endpoints: endpointRows.slice(0, 15),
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
        .map((b) => ({ bug: b.code, title: b.title, severity: b.severity, priority: b.priority, status: b.status, module: b.module, assignee: b.assignee?.name || '', foundBy: b.testCase?.code || '', createdAt: b.createdAt.toISOString(), updatedAt: b.updatedAt.toISOString() }));
      break;
    case 'api':
      rows = (await prisma.apiExecution.findMany({ where: { projectId, ...(since && { createdAt: { gte: since } }) }, orderBy: { createdAt: 'desc' } }))
        .map((a) => ({ time: a.createdAt.toISOString(), method: a.method, url: a.url, statusCode: a.statusCode ?? '', durationMs: a.durationMs, passed: a.passed, checks: `${a.passedChecks}/${a.totalChecks}`, error: a.error || '' }));
      break;
    case 'coverage':
      rows = (await loadRtm(projectId)).rows.map((r) => ({ requirement: r.code, title: r.title, priority: r.priority, status: r.status, coverage: r.coverage, testCases: r.testCases.map((t) => `${t.code} (${t.status})`).join('; ') }));
      break;
    default: throw new HttpError(400, 'type must be executions, defects, api or coverage');
  }
  const data = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, safe(v)])));
  res.type('text/csv').attachment(`${req.project.key}-${req.query.type}-report.csv`).send(`\uFEFF${Papa.unparse(data.length ? data : [{ note: 'No data in this period' }])}`);
});

export default router;
