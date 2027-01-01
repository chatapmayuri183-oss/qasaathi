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

/** Without an id there is no release yet: the latest result of every test case in the project counts instead. */
export async function readiness(release) {
  const { projectId } = release;
  const [runs, bugs, rtm, cases] = await Promise.all([
    !release.id ? [] : prisma.testRun.findMany({
      where: { releaseId: release.id }, orderBy: { createdAt: 'asc' },
      select: { id: true, code: true, name: true, build: true, environment: true, state: true, createdAt: true,
        items: { select: { code: true, title: true, status: true, testCase: { select: { priority: true } } } } },
    }),
    prisma.bug.findMany({ where: { projectId, archivedAt: null, status: { notIn: CLOSED_BUG } }, orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }], select: { code: true, title: true, severity: true, priority: true, status: true } }),
    loadRtm(projectId),
    release.id ? [] : prisma.testCase.findMany({ where: { projectId, archivedAt: null }, orderBy: { code: 'asc' }, select: { code: true, title: true, status: true, priority: true } }),
  ]);
  // A test in several runs of the release counts once, with the result of the latest run that has one.
  const latest = new Map();
  for (const run of runs) for (const i of run.items) if (!latest.has(i.code) || i.status !== 'NOT_RUN') latest.set(i.code, { ...i, run: run.code });
  const tests = release.id ? [...latest.values()] : cases.map(({ priority, ...t }) => ({ ...t, testCase: { priority }, run: null }));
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

  const uncovered = rtm.rows.filter((r) => r.status !== 'OBSOLETE' && r.coverage === 'UNCOVERED');
  const highRisk = uncovered.filter((r) => r.risk === 'HIGH').length;
  const untested = tests.filter((t) => t.status === 'NOT_RUN' || t.status === 'SKIPPED');
  const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  // Things the rules allow, but a person should know before deciding.
  const risks = [
    severities.HIGH > 0 && `${n(severities.HIGH, 'high severity bug')} open`,
    counts.FAILED > 0 && `${n(counts.FAILED, 'test')} failed`,
    counts.BLOCKED > 0 && `${n(counts.BLOCKED, 'test')} blocked`,
    untested.length > 0 && `${n(untested.length, 'test')} not run`,
    uncovered.length > 0 && `${n(uncovered.length, 'requirement')} without a test${highRisk ? ` (${highRisk} with a high business risk)` : ''}`,
  ].filter(Boolean);

  return {
    risks, untested: untested.slice(0, 50).map((t) => ({ code: t.code, title: t.title, status: t.status, priority: t.testCase?.priority || null })), untestedTotal: untested.length,
    uncovered: uncovered.slice(0, 50).map((r) => ({ code: r.code, title: r.title, priority: r.priority })),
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

const MAX_DAYS = 90;
const dayOf = (d) => new Date(d).toISOString().slice(0, 10);

/** How testing of a release went, day by day. Each day counts a test once, the same way as readiness, so the last day shows the same numbers. */
export async function releaseProgress(release) {
  const runs = await prisma.testRun.findMany({ where: { releaseId: release.id }, orderBy: { createdAt: 'asc' },
    select: { id: true, createdAt: true, items: { select: { code: true, testCaseId: true, status: true, updatedAt: true } } } });
  const results = await prisma.testExecution.findMany({ where: { run: { releaseId: release.id } }, orderBy: { executedAt: 'asc' }, select: { runId: true, testCaseId: true, status: true, executedAt: true } });
  const codeOf = new Map(runs.flatMap((r) => r.items.filter((i) => i.testCaseId).map((i) => [`${r.id} ${i.testCaseId}`, i.code])));
  const events = [
    ...runs.flatMap((r, order) => r.items.map((i) => ({ at: r.createdAt, order, code: i.code, status: 'NOT_RUN' }))),
    ...results.map((e) => ({ at: e.executedAt, order: runs.findIndex((r) => r.id === e.runId), code: codeOf.get(`${e.runId} ${e.testCaseId}`), status: e.status })).filter((e) => e.code),
    // The results of a deleted test case are gone, but the run still knows how it ended.
    ...runs.flatMap((r, order) => r.items.filter((i) => !i.testCaseId && i.status !== 'NOT_RUN').map((i) => ({ at: i.updatedAt, order, code: i.code, status: i.status }))),
  ].sort((a, b) => a.at - b.at);
  if (!events.length) return { days: [], left: 0, perDay: null };

  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const shown = new Map(); // code → { order, status }: the newest run that has a result for it
  const days = new Map();
  for (const e of events) {
    const old = shown.get(e.code);
    if (!old || (e.status !== 'NOT_RUN' && e.order >= old.order)) {
      if (old) counts[old.status] -= 1;
      counts[e.status] += 1;
      shown.set(e.code, { order: e.status === 'NOT_RUN' ? -1 : e.order, status: e.status });
    }
    days.set(dayOf(e.at), { ...counts });
  }
  const over = ['RELEASED', 'CANCELLED'].includes(release.status);
  const first = Date.parse(dayOf(events[0].at));
  const last = Date.parse(dayOf(over ? events.at(-1).at : new Date()));
  const all = [];
  for (let t = first, now = counts; t <= last; t += 86_400_000) { now = days.get(dayOf(t)) || now; all.push({ date: dayOf(t), ...now }); }
  const left = counts.NOT_RUN;
  // Today counts as a working day, so a release planned for today has one day left.
  const daysLeft = release.targetDate && !over ? Math.round((Date.parse(dayOf(release.targetDate)) - Date.parse(dayOf(new Date()))) / 86_400_000) + 1 : null;
  return { days: all.slice(-MAX_DAYS), left, late: daysLeft !== null && daysLeft < 1, perDay: left && daysLeft > 0 ? Math.ceil(left / daysLeft) : null };
}

/** The dashboard's answer to "Is it safe to ship?": four checkpoints, for the release being tested now or for the whole project. */
export async function shipCheck(projectId) {
  const release = await prisma.release.findFirst({ where: { projectId, status: 'TESTING' }, orderBy: [{ targetDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }] });
  const r = await readiness(release || { projectId });
  const met = (...keys) => r.checks.filter((c) => keys.includes(c.key)).every((c) => c.ok);
  const executed = r.total - r.counts.NOT_RUN;
  const { covered, total } = r.coverage;
  const { CRITICAL, HIGH } = r.severities;
  // 'ok' is met, 'stop' keeps the release back, 'open' is still to do but does not change the answer.
  const state = (ok, blocks = true) => (ok ? 'ok' : blocks ? 'stop' : 'open');
  const answer = {
    release: release && { id: release.id, name: release.name, targetDate: release.targetDate },
    ready: r.ready, risks: r.risks,
    // What keeps it back, with the number that is needed and the number there is now.
    reasons: r.checks.filter((c) => !c.ok).map((c) => ({ key: c.key, needed: c.label, now: c.actual, detail: c.detail })),
    started: r.started, total: r.total, decision: r.decision,
    checkpoints: [
      { key: 'coverage', label: 'Requirements covered', state: state(total > 0 && covered === total && met('coverage'), !met('coverage')), text: total ? `${covered} of ${total} have a test` : 'No requirements yet' },
      { key: 'tests', label: 'Tests passed', state: state(r.total > 0 && met('executed', 'passRate', 'p0Passed')), text: !r.total ? 'No tests yet' : !executed ? `None of ${r.total} has a result` : `${executed} of ${r.total} run, ${r.passRate}% passed` },
      { key: 'bugs', label: 'Serious bugs closed', state: state(!CRITICAL && !HIGH && met('maxCritical', 'maxHigh'), !met('maxCritical', 'maxHigh')), text: CRITICAL || HIGH ? `${CRITICAL ? `${CRITICAL} critical` : ''}${CRITICAL && HIGH ? ' and ' : ''}${HIGH ? `${HIGH} high` : ''} open` : 'No critical or high bug open' },
      { key: 'signoff', label: 'Decision made', state: state(r.decision === 'GO', r.decision === 'NO_GO'), text: r.decision ? (r.decision === 'GO' ? 'Ship it' : 'Do not ship') : release ? 'Nobody has decided yet' : 'No release yet' },
    ],
  };
  return { ...answer, missing: answer.checkpoints.filter((c) => c.state === 'stop').length };
}
