// Test runs: a chosen set of test cases tested against one build or release, with results kept separately from other runs.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { suiteFilter } from '../utils/suites.js';
import { recordResult, resultSchema } from '../utils/results.js';
import crypto from 'node:crypto';
import { readiness, releaseProgress, rulesSchema } from '../utils/readiness.js';
import { TYPES } from '../constants.js';

const router = Router({ mergeParams: true });
const MAX_ITEMS = 5000;
const RUN_STATUSES = ['NOT_RUN', 'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];
const optionalId = z.preprocess((v) => v || null, z.string().nullable()).optional();

const details = {
  name: z.string().trim().min(3).max(150),
  description: z.string().max(5000).optional(),
  build: z.string().trim().max(100).optional(),
  environment: z.string().trim().max(100).optional(),
  releaseId: optionalId,
};
export const selection = z.object({
  mode: z.enum(['all', 'filter', 'ids', 'run']).default('all'),
  ids: z.array(z.string()).max(MAX_ITEMS).optional(),
  suiteId: z.string().optional(),
  module: z.string().max(100).optional(),
  priorities: z.array(z.enum(['P0', 'P1', 'P2', 'P3'])).optional(),
  types: z.array(z.enum(TYPES)).optional(),
  fromRunId: z.string().optional(),
  statuses: z.array(z.enum(RUN_STATUSES)).optional(),
  approvedOnly: z.boolean().optional(),
});

const checkRelease = async (req, releaseId) => {
  if (releaseId && !(await prisma.release.findFirst({ where: { id: releaseId, projectId: req.project.id } }))) {
    throw new HttpError(400, 'Release does not belong to this project');
  }
};
export const checkMember = async (req, userId, what = 'Assignee') => {
  if (userId && !(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: req.project.id, userId } } }))) {
    throw new HttpError(400, `${what} must be a project member`);
  }
};

// A run can be opened by its id or by its code (RUN-001), so links can use the readable one.
const find = async (req, id = req.params.id) => {
  const run = await prisma.testRun.findFirst({
    where: { projectId: req.project.id, OR: [{ id }, { code: id }] },
    include: { release: { select: { id: true, name: true } }, createdBy: { select: { id: true, name: true } } },
  });
  if (!run) throw new HttpError(404, 'Test run not found');
  return run;
};
const mustBeOpen = (run) => { if (run.state === 'CLOSED') throw new HttpError(409, `${run.code} is closed. Reopen it to change results`); };

/** { runId: { PASSED: 3, … } } counted by the database. */
export async function countsByRun(runIds) {
  const rows = runIds.length ? await prisma.testRunItem.groupBy({ by: ['runId', 'status'], where: { runId: { in: runIds } }, _count: true }) : [];
  const out = Object.fromEntries(runIds.map((id) => [id, Object.fromEntries(RUN_STATUSES.map((s) => [s, 0]))]));
  for (const r of rows) out[r.runId][r.status] = r._count;
  return out;
}

export async function chooseCases(req, select) {
  const where = { projectId: req.project.id, archivedAt: null, ...(select.approvedOnly && { reviewState: 'APPROVED' }) };
  if (select.mode === 'ids') where.id = { in: select.ids || [] };
  if (select.mode === 'filter') {
    if (select.suiteId) Object.assign(where, await suiteFilter(req.project.id, select.suiteId));
    if (select.module) where.module = { equals: select.module, mode: 'insensitive' };
    if (select.priorities?.length) where.priority = { in: select.priorities };
    if (select.types?.length) where.type = { in: select.types };
  }
  if (select.mode === 'run') {
    const from = await find(req, select.fromRunId || '');
    const items = await prisma.testRunItem.findMany({
      where: { runId: from.id, testCaseId: { not: null }, ...(select.statuses?.length && { status: { in: select.statuses } }) }, select: { testCaseId: true },
    });
    where.id = { in: items.map((i) => i.testCaseId) };
  }
  return prisma.testCase.findMany({ where, orderBy: [{ priority: 'asc' }, { code: 'asc' }], take: MAX_ITEMS, select: { id: true, code: true, title: true } });
}

router.get('/', async (req, res) => {
  const { state, releaseId } = req.query;
  const runs = await prisma.testRun.findMany({
    where: { projectId: req.project.id, ...(['OPEN', 'CLOSED'].includes(state) && { state }), ...(typeof releaseId === 'string' && releaseId && { releaseId }) },
    orderBy: { createdAt: 'desc' }, take: 200,
    include: { release: { select: { id: true, name: true } }, createdBy: { select: { name: true } } },
  });
  const counts = await countsByRun(runs.map((r) => r.id));
  ok(res, runs.map((r) => ({ ...r, counts: counts[r.id] })));
});

// How many test cases a choice would add, shown before the run is created.
router.post('/preview', async (req, res) => ok(res, { count: (await chooseCases(req, parse(selection, req.body))).length }));

/** Also used by schedules. */
export async function createRun(req, body) {
  const { select, assigneeId, ...data } = parse(z.object({ ...details, assigneeId: optionalId, select: selection.default({ mode: 'all' }) }), body);
  await checkRelease(req, data.releaseId);
  await checkMember(req, assigneeId);
  const cases = await chooseCases(req, select);
  if (!cases.length) throw new HttpError(400, 'No test cases match this choice');
  const run = await prisma.$transaction(async (tx) => {
    const { runCounter } = await tx.project.update({ where: { id: req.project.id }, data: { runCounter: { increment: 1 } } });
    const created = await tx.testRun.create({ data: {
      ...data, environment: data.environment || req.project.environment, projectId: req.project.id, createdById: req.user.id,
      code: `${req.project.key}-RUN-${String(runCounter).padStart(3, '0')}`,
    } });
    await tx.testRunItem.createMany({ data: cases.map((c, i) => ({ runId: created.id, testCaseId: c.id, code: c.code, title: c.title, position: i, assigneeId: assigneeId || null })) });
    // Starting to test a planned release moves it to "Testing".
    if (data.releaseId) await tx.release.updateMany({ where: { id: data.releaseId, status: 'PLANNED' }, data: { status: 'TESTING' } });
    await logActivity(tx, req, `Started ${created.code} "${created.name}" with ${cases.length} test ${cases.length === 1 ? 'case' : 'cases'}`);
    return created;
  }, { timeout: 30_000 });
  await notify({ userId: assigneeId, actorId: req.user.id, type: 'runAssigned', message: `${cases.length} tests in ${run.code} "${run.name}" were assigned to you`, link: `/test-runs/${run.code}` });
  return { ...run, total: cases.length };
}
router.post('/', async (req, res) => {
  const run = await createRun(req, req.body);
  ok(res, run, `${run.code} started`, 201);
});

router.get('/:id', async (req, res) => {
  const run = await find(req);
  const items = await prisma.testRunItem.findMany({
    where: { runId: run.id }, orderBy: [{ position: 'asc' }, { id: 'asc' }],
    include: {
      assignee: { select: { id: true, name: true } },
      testCase: { select: { priority: true, module: true, archivedAt: true, bugs: { where: { archivedAt: null, status: { notIn: ['VERIFIED', 'CLOSED'] } }, select: { id: true, code: true } } } },
    },
  });
  ok(res, { ...run, counts: (await countsByRun([run.id]))[run.id], items: items.map(({ testCase, ...i }) => ({ ...i, priority: testCase?.priority, module: testCase?.module, openBugs: testCase?.bugs || [], missing: !testCase })) });
});

router.patch('/:id', async (req, res) => {
  const run = await find(req);
  const data = parse(z.object({ ...details, state: z.enum(['OPEN', 'CLOSED']) }).partial(), req.body);
  await checkRelease(req, data.releaseId);
  const stateChanged = data.state && data.state !== run.state;
  await prisma.testRun.update({ where: { id: run.id }, data: { ...data, ...(stateChanged && { closedAt: data.state === 'CLOSED' ? new Date() : null }) } });
  await logActivity(prisma, req, stateChanged ? `${data.state === 'CLOSED' ? 'Closed' : 'Reopened'} ${run.code}` : `Updated ${run.code}`);
  ok(res, await find(req, run.id), 'Test run saved');
});

router.delete('/:id', async (req, res) => {
  ownerOrAdmin(req);
  const run = await find(req);
  await prisma.testRun.delete({ where: { id: run.id } });
  await logActivity(prisma, req, `Deleted ${run.code}`);
  ok(res, null, 'Test run deleted. Its results stay in the history of each test case');
});

router.post('/:id/items', async (req, res) => {
  const run = await find(req);
  mustBeOpen(run);
  const { ids } = parse(z.object({ ids: z.array(z.string()).min(1).max(MAX_ITEMS) }), req.body);
  const cases = await chooseCases(req, { mode: 'ids', ids });
  const last = await prisma.testRunItem.aggregate({ where: { runId: run.id }, _max: { position: true } });
  const start = (last._max.position ?? -1) + 1;
  const { count } = await prisma.testRunItem.createMany({ skipDuplicates: true, data: cases.map((c, i) => ({ runId: run.id, testCaseId: c.id, code: c.code, title: c.title, position: start + i })) });
  await logActivity(prisma, req, `Added ${count} test cases to ${run.code}`);
  ok(res, { added: count }, `Added ${count} test cases`, 201);
});

router.delete('/:id/items/:itemId', async (req, res) => {
  const run = await find(req);
  mustBeOpen(run);
  const { count } = await prisma.testRunItem.deleteMany({ where: { id: req.params.itemId, runId: run.id, status: 'NOT_RUN' } });
  if (!count) throw new HttpError(409, 'Only tests without a result can be removed from a run');
  ok(res, null, 'Removed from the run');
});

router.post('/:id/assign', async (req, res) => {
  const run = await find(req);
  mustBeOpen(run);
  const { itemIds, assigneeId } = parse(z.object({ itemIds: z.array(z.string()).min(1).max(MAX_ITEMS), assigneeId: optionalId }), req.body);
  await checkMember(req, assigneeId);
  const { count } = await prisma.testRunItem.updateMany({ where: { id: { in: itemIds }, runId: run.id }, data: { assigneeId: assigneeId || null } });
  await notify({ userId: assigneeId, actorId: req.user.id, type: 'runAssigned', message: `${count} test${count === 1 ? '' : 's'} in ${run.code} "${run.name}" ${count === 1 ? 'was' : 'were'} assigned to you`, link: `/test-runs/${run.code}` });
  ok(res, { updated: count }, 'Tests assigned');
});

router.post('/:id/items/:itemId/execute', async (req, res) => {
  const run = await find(req);
  mustBeOpen(run);
  const item = await prisma.testRunItem.findFirst({ where: { id: req.params.itemId, runId: run.id }, include: { testCase: true } });
  if (!item) throw new HttpError(404, 'This test is not in the run');
  if (!item.testCase) throw new HttpError(409, 'This test case was deleted');
  ok(res, await recordResult(req, item.testCase, parse(resultSchema, req.body), { run, item }), 'Result saved', 201);
});

/** What changed between two runs, for example the last release and this one. */
router.get('/:id/compare/:otherId', async (req, res) => {
  const [run, other] = await Promise.all([find(req), find(req, req.params.otherId)]);
  const load = (runId) => prisma.testRunItem.findMany({ where: { runId }, orderBy: { position: 'asc' }, select: { testCaseId: true, code: true, title: true, status: true } });
  const [now, before] = await Promise.all([load(run.id), load(other.id)]);
  const old = Object.fromEntries(before.map((i) => [i.code, i]));
  const rows = now.map((i) => ({ code: i.code, title: i.title, before: old[i.code]?.status ?? null, now: i.status }));
  const nowCodes = new Set(now.map((i) => i.code));
  ok(res, {
    run: { code: run.code, name: run.name }, other: { code: other.code, name: other.name },
    newFailures: rows.filter((r) => r.now === 'FAILED' && r.before !== 'FAILED'),
    fixed: rows.filter((r) => r.before === 'FAILED' && r.now === 'PASSED'),
    stillFailing: rows.filter((r) => r.before === 'FAILED' && r.now === 'FAILED'),
    notRunYet: rows.filter((r) => r.now === 'NOT_RUN' && r.before && r.before !== 'NOT_RUN'),
    onlyBefore: before.filter((i) => !nowCodes.has(i.code)).map((i) => ({ code: i.code, title: i.title, before: i.status, now: null })),
  });
});

export default router;

// ---- releases ----
export const releases = Router({ mergeParams: true });
const RELEASE_STATUSES = ['PLANNED', 'TESTING', 'RELEASED', 'CANCELLED'];
const releaseSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(2000).optional(),
  targetDate: z.preprocess((v) => (v === '' ? null : v), z.coerce.date().nullable()).optional(),
  status: z.enum(RELEASE_STATUSES).optional(),
});
const findRelease = async (req) => {
  const release = await prisma.release.findFirst({ where: { id: req.params.id, projectId: req.project.id }, include: { decidedBy: { select: { name: true } } } });
  if (!release) throw new HttpError(404, 'Release not found');
  return release;
};

releases.get('/', async (req, res) => ok(res, await prisma.release.findMany({
  where: { projectId: req.project.id }, orderBy: [{ createdAt: 'desc' }], omit: { shareToken: true }, include: { _count: { select: { runs: true } } },
})));

releases.post('/', async (req, res) => {
  const data = parse(releaseSchema, req.body);
  if (await prisma.release.findUnique({ where: { projectId_name: { projectId: req.project.id, name: data.name } } })) throw new HttpError(409, `Release ${data.name} already exists`);
  const release = await prisma.release.create({ data: { ...data, projectId: req.project.id } });
  await logActivity(prisma, req, `Added release ${release.name}`);
  ok(res, release, 'Release added', 201);
});

releases.patch('/:id', async (req, res) => {
  const release = await findRelease(req);
  const data = parse(releaseSchema.partial(), req.body);
  if (data.name && await prisma.release.findFirst({ where: { projectId: req.project.id, name: data.name, id: { not: release.id } } })) throw new HttpError(409, `Release ${data.name} already exists`);
  const { shareToken, ...updated } = await prisma.release.update({ where: { id: release.id }, data });
  await logActivity(prisma, req, `Updated release ${updated.name}`);
  ok(res, updated, 'Release saved');
});

/** Is this release ready? See utils/readiness.js for how it is worked out. */
releases.get('/:id', async (req, res) => {
  const release = await findRelease(req);
  ok(res, { ...(await readiness(release)), shareToken: release.shareToken });
});

/** Results per day, for the chart on the release page. */
releases.get('/:id/progress', async (req, res) => ok(res, await releaseProgress(await findRelease(req))));

releases.put('/:id/rules', async (req, res) => {
  ownerOrAdmin(req);
  const release = await findRelease(req);
  await prisma.release.update({ where: { id: release.id }, data: { rules: { ...release.rules, ...parse(rulesSchema, req.body) } } });
  await logActivity(prisma, req, `Changed what release ${release.name} needs to be ready`);
  ok(res, await readiness(await findRelease(req)), 'Rules saved');
});

// The numbers advise; a person decides, and the reason stays with the release.
releases.put('/:id/decision', async (req, res) => {
  const release = await findRelease(req);
  const { decision, note } = parse(z.object({ decision: z.enum(['GO', 'NO_GO']).nullable(), note: z.string().trim().max(2000).default('') }), req.body);
  await prisma.release.update({ where: { id: release.id }, data: { decision, decisionNote: decision ? note : '', decidedAt: decision ? new Date() : null, decidedById: decision ? req.user.id : null } });
  await logActivity(prisma, req, decision ? `Decided ${decision === 'GO' ? 'to ship' : 'not to ship'} release ${release.name}` : `Took back the decision on release ${release.name}`);
  ok(res, await readiness(await findRelease(req)), 'Decision saved');
});

releases.post('/:id/share', async (req, res) => {
  ownerOrAdmin(req);
  const release = await findRelease(req);
  const { shareToken } = await prisma.release.update({ where: { id: release.id }, data: { shareToken: crypto.randomBytes(24).toString('hex') } });
  await logActivity(prisma, req, `Made a read-only link for release ${release.name}`);
  ok(res, { shareToken }, 'Link created', 201);
});
releases.delete('/:id/share', async (req, res) => {
  ownerOrAdmin(req);
  const release = await findRelease(req);
  await prisma.release.update({ where: { id: release.id }, data: { shareToken: null } });
  await logActivity(prisma, req, `Switched off the read-only link for release ${release.name}`);
  ok(res, null, 'The link no longer works');
});

releases.delete('/:id', async (req, res) => {
  ownerOrAdmin(req);
  const release = await findRelease(req);
  await prisma.release.delete({ where: { id: release.id } });
  await logActivity(prisma, req, `Deleted release ${release.name}`);
  ok(res, null, 'Release deleted. Its test runs are kept');
});
