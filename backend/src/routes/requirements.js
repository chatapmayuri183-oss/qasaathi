import { Router } from 'express';
import Papa from 'papaparse';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { CLOSED_BUG } from '../utils/results.js';

const router = Router({ mergeParams: true });
export const REQ_STATUSES = ['DRAFT', 'REVIEW', 'APPROVED', 'IMPLEMENTED', 'OBSOLETE'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const RISKS = ['HIGH', 'MEDIUM', 'LOW'];

const schema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().max(10_000).optional(),
  acceptanceCriteria: z.string().max(10_000).optional(),
  module: z.string().max(100).optional(),
  priority: z.enum(PRIORITIES).optional(),
  risk: z.enum(RISKS).optional(),
  status: z.enum(REQ_STATUSES).optional(),
});

const bulkSchema = z.object({ items: z.array(schema).min(1).max(100), documentId: z.string().optional() });

const caseSelect = { id: true, code: true, title: true, status: true, priority: true, recheck: true };

/**
 * Coverage of one requirement, from the latest status of its linked test cases.
 * UNCOVERED: no tests · NOT_RUN: tests exist but none executed · FAILING: any failed · BLOCKED: any blocked
 * PASSING: every linked test passed · IN_PROGRESS: some passed, others not run yet.
 */
export function coverageOf(testCases) {
  if (!testCases.length) return 'UNCOVERED';
  const statuses = testCases.map((t) => t.status);
  if (statuses.includes('FAILED')) return 'FAILING';
  if (statuses.includes('BLOCKED')) return 'BLOCKED';
  if (statuses.every((s) => s === 'PASSED')) return 'PASSING';
  if (statuses.every((s) => s === 'NOT_RUN' || s === 'SKIPPED')) return 'NOT_RUN';
  return 'IN_PROGRESS';
}

export function rtmSummary(rows) {
  const active = rows.filter((r) => r.status !== 'OBSOLETE');
  const covered = active.filter((r) => r.coverage !== 'UNCOVERED').length;
  const passing = active.filter((r) => r.coverage === 'PASSING').length;
  const pct = (n) => (active.length ? Math.round((n / active.length) * 100) : 0);
  const byCoverage = Object.fromEntries(['UNCOVERED', 'NOT_RUN', 'IN_PROGRESS', 'PASSING', 'FAILING', 'BLOCKED']
    .map((k) => [k, active.filter((r) => r.coverage === k).length]));
  return { total: active.length, obsolete: rows.length - active.length, covered, uncovered: active.length - covered,
    coveragePercent: pct(covered), passingPercent: pct(passing), byCoverage };
}

export async function loadRtm(projectId) {
  const reqs = await prisma.requirement.findMany({
    where: { projectId }, orderBy: { code: 'asc' }, include: { testCases: { where: { archivedAt: null }, select: caseSelect, orderBy: { code: 'asc' } } },
  });
  const rows = reqs.map((r) => ({ ...r, coverage: coverageOf(r.testCases) }));
  return { rows, summary: rtmSummary(rows) };
}

const find = async (req) => {
  const requirement = await prisma.requirement.findFirst({
    where: { projectId: req.project.id, OR: [{ id: req.params.id }, { code: req.params.id }] }, include: { document: { select: { id: true, name: true } }, testCases: { where: { archivedAt: null }, select: caseSelect, orderBy: { code: 'asc' } } },
  });
  if (!requirement) throw new HttpError(404, 'Requirement not found');
  return { ...requirement, coverage: coverageOf(requirement.testCases) };
};

// IDs come from a per-project counter inside a transaction, like test cases and bugs.
const createRequirements = (req, items) => prisma.$transaction(async (tx) => {
  const { reqCounter } = await tx.project.update({ where: { id: req.project.id }, data: { reqCounter: { increment: items.length } } });
  const created = [];
  for (const [i, item] of items.entries()) {
    created.push(await tx.requirement.create({ data: {
      ...item, projectId: req.project.id, createdById: req.user.id,
      code: `${req.project.key}-REQ-${String(reqCounter - items.length + i + 1).padStart(3, '0')}`,
    } }));
  }
  await logActivity(tx, req, items.length === 1 ? `Added requirement ${created[0].code}` : `Imported ${items.length} requirements`);
  return created;
}, { timeout: 30_000 });

router.get('/', async (req, res) => {
  const { search, status, priority, risk } = req.query;
  const where = {
    projectId: req.project.id,
    ...(REQ_STATUSES.includes(status) && { status }),
    ...(PRIORITIES.includes(priority) && { priority }),
    ...(RISKS.includes(risk) && { risk }),
    ...(typeof search === 'string' && search && {
      OR: ['title', 'code', 'module', 'description'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } })),
    }),
  };
  const items = await prisma.requirement.findMany({ where, orderBy: { code: 'asc' }, include: { testCases: { where: { archivedAt: null }, select: caseSelect, orderBy: { code: 'asc' } } } });
  ok(res, items.map((r) => ({ ...r, coverage: coverageOf(r.testCases) })));
});

router.get('/rtm', async (req, res) => ok(res, await loadRtm(req.project.id)));

const RISK_WEIGHT = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const NEED = { FAILING: 4, UNCOVERED: 4, BLOCKED: 3, NOT_RUN: 3, IN_PROGRESS: 2, PASSING: 0 };
const WHY = { FAILING: 'a test fails', UNCOVERED: 'no test case yet', BLOCKED: 'a test is blocked', NOT_RUN: 'not tested yet', IN_PROGRESS: 'only partly tested' };

/**
 * What to test first: the business risk a person chose, times what the results say is still open.
 * A requirement whose tests all pass is left out, unless it changed or has an open bug.
 */
export function testFirst(rows, openBugs) {
  return rows.filter((r) => r.status !== 'OBSOLETE').map((r) => {
    const bugs = r.testCases.reduce((n, t) => n + (openBugs[t.id] || 0), 0);
    const changed = r.testCases.some((t) => t.recheck.split(' ').includes(r.code));
    const score = RISK_WEIGHT[r.risk] * (NEED[r.coverage] + (bugs ? 1 : 0) + (changed ? 1 : 0));
    const reasons = [WHY[r.coverage], bugs && `${bugs} open bug${bugs === 1 ? '' : 's'}`, changed && 'the requirement changed'].filter(Boolean);
    return { id: r.id, code: r.code, title: r.title, risk: r.risk, priority: r.priority, coverage: r.coverage, score, reasons, testCaseIds: r.testCases.map((t) => t.id) };
  }).filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || RISK_WEIGHT[b.risk] - RISK_WEIGHT[a.risk] || a.priority.localeCompare(b.priority) || a.code.localeCompare(b.code));
}

router.get('/test-first', async (req, res) => {
  const [{ rows }, bugs] = await Promise.all([
    loadRtm(req.project.id),
    prisma.bug.groupBy({ by: ['testCaseId'], where: { projectId: req.project.id, archivedAt: null, testCaseId: { not: null }, status: { notIn: CLOSED_BUG } }, _count: true }),
  ]);
  ok(res, { total: rows.filter((r) => r.status !== 'OBSOLETE').length, items: testFirst(rows, Object.fromEntries(bugs.map((b) => [b.testCaseId, b._count]))) });
});

const safeCell = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

router.get('/rtm/export', async (req, res) => {
  const { rows } = await loadRtm(req.project.id);
  const data = rows.map((r) => ({
    requirement: r.code, title: safeCell(r.title), priority: r.priority, risk: r.risk, status: r.status, coverage: r.coverage,
    testCases: r.testCases.map((t) => `${t.code} (${t.status})`).join('; '),
  }));
  res.type('text/csv').attachment(`${req.project.key}-traceability-matrix.csv`).send(`\uFEFF${Papa.unparse(data)}`);
});

router.post('/', async (req, res) => {
  const [created] = await createRequirements(req, [parse(schema, req.body)]);
  ok(res, created, 'Requirement added', 201);
});

// Saves several reviewed requirements at once (used by "Extract requirements from a document").
router.post('/bulk', async (req, res) => {
  const { items, documentId } = parse(bulkSchema, req.body);
  if (documentId && !(await prisma.document.findFirst({ where: { id: documentId, projectId: req.project.id }, select: { id: true } }))) throw new HttpError(400, 'Document not found in this project');
  const created = await createRequirements(req, items.map((item) => ({ ...item, ...(documentId && { documentId }) })));
  ok(res, { created: created.length, codes: created.map((r) => r.code) }, `Added ${created.length} requirements`, 201);
});

router.post('/import', async (req, res) => {
  const { csv } = parse(z.object({ csv: z.string().min(1).max(900_000) }), req.body);
  const parsed = Papa.parse(csv.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  if (!parsed.data.length) throw new HttpError(400, 'The CSV has no data rows');
  if (parsed.data.length > 500) throw new HttpError(400, 'Import at most 500 rows at a time');
  const cols = ['title', 'description', 'acceptanceCriteria', 'module', 'priority', 'risk', 'status'];
  const errors = [];
  const items = parsed.data.map((row, i) => {
    const clean = Object.fromEntries(cols.filter((c) => row[c]?.trim()).map((c) => [c, row[c].trim()]));
    for (const k of ['priority', 'risk', 'status']) if (clean[k]) clean[k] = clean[k].toUpperCase();
    const result = schema.safeParse(clean);
    if (!result.success) errors.push(`Row ${i + 2}: ${result.error.issues.map((e) => `${e.path.join('.')} ${e.message}`).join(', ')}`);
    return result.data;
  });
  if (errors.length) throw new HttpError(400, `Nothing imported. ${errors.slice(0, 5).join(' | ')}`, errors);
  const created = await createRequirements(req, items);
  ok(res, { imported: created.length }, `Imported ${created.length} requirements`, 201);
});

router.get('/:id', async (req, res) => ok(res, await find(req)));

router.patch('/:id', async (req, res) => {
  const requirement = await find(req);
  const data = parse(schema.partial(), req.body);
  await prisma.requirement.update({ where: { id: requirement.id }, data });
  // New wording can make its test cases wrong, so each one is marked until somebody has looked at it.
  const reworded = ['title', 'description', 'acceptanceCriteria'].some((k) => data[k] !== undefined && data[k].trim() !== requirement[k].trim());
  const recheck = reworded ? requirement.testCases : [];
  for (const t of recheck) {
    const codes = t.recheck.split(' ').filter(Boolean);
    if (!codes.includes(requirement.code)) await prisma.testCase.update({ where: { id: t.id }, data: { recheck: [...codes, requirement.code].join(' ') } });
  }
  await logActivity(prisma, req, `Updated requirement ${requirement.code}${recheck.length ? `. ${recheck.length} test case${recheck.length === 1 ? '' : 's'} to check again` : ''}`);
  ok(res, { ...(await find(req)), recheck: recheck.length }, 'Requirement updated');
});

router.delete('/:id', async (req, res) => {
  const requirement = await find(req);
  await prisma.requirement.delete({ where: { id: requirement.id } });
  await logActivity(prisma, req, `Deleted requirement ${requirement.code}`);
  ok(res, null, 'Requirement deleted');
});

/** Replaces the set of linked test cases. */
router.put('/:id/test-cases', async (req, res) => {
  const requirement = await find(req);
  const { testCaseIds } = parse(z.object({ testCaseIds: z.array(z.string()).max(500) }), req.body);
  const ids = [...new Set(testCaseIds)];
  // Archived test cases are not on the form, so their links are kept as they are.
  const archived = await prisma.testCase.findMany({ where: { archivedAt: { not: null }, requirements: { some: { id: requirement.id } } }, select: { id: true } });
  const valid = await prisma.testCase.count({ where: { id: { in: ids }, projectId: req.project.id } });
  if (valid !== ids.length) throw new HttpError(400, 'Some test cases do not belong to this project');
  await prisma.requirement.update({ where: { id: requirement.id }, data: { testCases: { set: [...ids.map((id) => ({ id })), ...archived] } } });
  await logActivity(prisma, req, `Linked ${ids.length} test case${ids.length === 1 ? '' : 's'} to ${requirement.code}`);
  ok(res, await find(req), 'Links updated');
});

export default router;
