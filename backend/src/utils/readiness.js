// Answers one question for a release: is it ready? Every reason is a number that can be checked.
import { z } from 'zod';
import { prisma } from '../db.js';
import { loadRtm } from '../routes/requirements.js';
import { CLOSED_BUG } from './results.js';

const percent = z.number().int().min(0).max(100).nullable();
const count = z.number().int().min(0).max(1000).nullable();
export const rulesSchema = z.object({
  executed: percent, passRate: percent, p0Passed: z.boolean(), maxCritical: count, maxHigh: count, coverage: percent,
}).partial();
/** null or false switches a rule off. */
export const DEFAULT_RULES = { executed: 100, passRate: 95, p0Passed: true, maxCritical: 0, maxHigh: null, coverage: null };

const STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'];
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export async function readiness(release) {
  const { projectId } = release;
  const [runs, bugs, rtm] = await Promise.all([
    prisma.testRun.findMany({
      where: { releaseId: release.id }, orderBy: { createdAt: 'asc' },
      select: { id: true, code: true, name: true, build: true, environment: true, state: true, createdAt: true,
        items: { select: { code: true, title: true, status: true, testCase: { select: { priority: true } } } } },
    }),
    prisma.bug.findMany({ where: { projectId, archivedAt: null, status: { notIn: CLOSED_BUG } }, orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }], select: { code: true, title: true, severity: true, priority: true, status: true } }),
    loadRtm(projectId),
  ]);
  // A test in several runs of the release counts once, with the result of the latest run that has one.
  const latest = new Map();
  for (const run of runs) for (const i of run.items) if (!latest.has(i.code) || i.status !== 'NOT_RUN') latest.set(i.code, { ...i, run: run.code });
  const tests = [...latest.values()];
  const counts = Object.fromEntries(STATUSES.map((s) => [s, tests.filter((t) => t.status === s).length]));
  const executed = tests.length - counts.NOT_RUN;
  const severities = Object.fromEntries(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => [s, bugs.filter((b) => b.severity === s).length]));
  const p0 = tests.filter((t) => t.testCase?.priority === 'P0');
  const p0Passed = p0.filter((t) => t.status === 'PASSED').length;

  const rules = { ...DEFAULT_RULES, ...release.rules };
  const on = (v) => v !== null && v !== false && v !== undefined;
  const checks = [
    on(rules.executed) && { key: 'executed', label: rules.executed === 100 ? 'Every test has a result' : `At least ${rules.executed}% of the tests have a result`, actual: `${pct(executed, tests.length)}%`, detail: `${executed} of ${tests.length}`, ok: tests.length > 0 && (executed / tests.length) * 100 >= rules.executed },
    on(rules.passRate) && { key: 'passRate', label: rules.passRate === 100 ? 'Every test that was run passed' : `At least ${rules.passRate}% of the tests that were run passed`, actual: `${pct(counts.PASSED, executed)}%`, detail: `${counts.PASSED} of ${executed}`, ok: executed > 0 && (counts.PASSED / executed) * 100 >= rules.passRate },
    on(rules.p0Passed) && { key: 'p0Passed', label: 'Every P0 test passed', actual: `${p0Passed} of ${p0.length}`, detail: p0.length ? '' : 'There are no P0 tests in this release', ok: p0Passed === p0.length },
    on(rules.maxCritical) && { key: 'maxCritical', label: rules.maxCritical ? `At most ${rules.maxCritical} open critical bugs` : 'No open critical bugs', actual: String(severities.CRITICAL), detail: '', ok: severities.CRITICAL <= rules.maxCritical },
    on(rules.maxHigh) && { key: 'maxHigh', label: rules.maxHigh ? `At most ${rules.maxHigh} open high severity bugs` : 'No open high severity bugs', actual: String(severities.HIGH), detail: '', ok: severities.HIGH <= rules.maxHigh },
    on(rules.coverage) && { key: 'coverage', label: rules.coverage === 100 ? 'Every requirement has a test' : `At least ${rules.coverage}% of the requirements have tests`, actual: `${rtm.summary.coveragePercent}%`, detail: `${rtm.summary.covered} of ${rtm.summary.total}`, ok: rtm.summary.total > 0 && rtm.summary.coveragePercent >= rules.coverage },
  ].filter(Boolean);

  return {
    release: { id: release.id, name: release.name, description: release.description, status: release.status, targetDate: release.targetDate },
    ready: tests.length > 0 && checks.every((c) => c.ok), started: executed > 0,
    checks, rules, counts, total: tests.length, passRate: pct(counts.PASSED, executed), executedPercent: pct(executed, tests.length),
    severities, coverage: rtm.summary,
    problems: tests.filter((t) => t.status === 'FAILED' || t.status === 'BLOCKED').map((t) => ({ code: t.code, title: t.title, status: t.status, priority: t.testCase?.priority || null, run: t.run })),
    bugs: bugs.slice(0, 50), openBugs: bugs.length,
    runs: runs.map(({ items, ...r }) => ({ ...r, counts: Object.fromEntries(STATUSES.map((s) => [s, items.filter((i) => i.status === s).length])) })),
    decision: release.decision, decisionNote: release.decisionNote, decidedAt: release.decidedAt, decidedBy: release.decidedBy?.name || null,
  };
}
