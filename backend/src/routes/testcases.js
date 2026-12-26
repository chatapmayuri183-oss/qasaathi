import { Router } from 'express';
import Papa from 'papaparse';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { HttpError, ok, parse, paging } from '../utils/http.js';

const router = Router({ mergeParams: true });
import { TYPES } from '../constants.js';

export { TYPES };
const STATUSES = ['NOT_RUN', 'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const text = z.string().max(5000).optional();

const schema = z.object({
  title: z.string().trim().min(3).max(200),
  module: z.string().max(100).optional(),
  description: text, preconditions: text, testData: text,
  steps: z.array(z.string().trim().min(1).max(1000)).max(50).optional(),
  expectedResult: z.string().trim().min(1).max(5000),
  priority: z.enum(PRIORITIES).optional(),
  type: z.enum(TYPES).optional(),
  requirementRef: z.string().max(50).optional(),
  suiteId: z.preprocess((v) => v || null, z.string().nullable()).optional(),
});

export const checkSuite = async (req, suiteId) => {
  if (suiteId && !(await prisma.testSuite.findFirst({ where: { id: suiteId, projectId: req.project.id } }))) {
    throw new HttpError(400, 'Suite does not belong to this project');
  }
};

const find = async (req) => {
  const tc = await prisma.testCase.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!tc) throw new HttpError(404, 'Test case not found');
  return tc;
};

// The counter is incremented inside the transaction, so codes stay unique under concurrent requests.
// A Requirement ID such as DEMO-REQ-001 links the test case to that requirement automatically.
const requirementLink = async (db, projectId, ref) => {
  const code = ref?.trim().toUpperCase();
  if (!code) return {};
  const requirement = await db.requirement.findUnique({ where: { projectId_code: { projectId, code } }, select: { id: true } });
  return requirement ? { requirements: { connect: { id: requirement.id } } } : {};
};

export const createCases = (req, items, message) => prisma.$transaction(async (tx) => {
  const { tcCounter } = await tx.project.update({
    where: { id: req.project.id }, data: { tcCounter: { increment: items.length } },
  });
  const created = [];
  for (const [i, item] of items.entries()) {
    const n = tcCounter - items.length + i + 1;
    created.push(await tx.testCase.create({
      data: {
        ...item, code: `${req.project.key}-TC-${String(n).padStart(3, '0')}`, projectId: req.project.id, createdById: req.user.id,
        ...(await requirementLink(tx, req.project.id, item.requirementRef)),
      },
    }));
  }
  await logActivity(tx, req, message || (items.length === 1 ? `Created test case ${created[0].code}` : `Imported ${items.length} test cases`));
  return created;
}, { timeout: 30_000 });

const filters = (req) => {
  const { search, status, priority, type, suiteId } = req.query;
  return {
    projectId: req.project.id,
    ...(STATUSES.includes(status) && { status }),
    ...(PRIORITIES.includes(priority) && { priority }),
    ...(TYPES.includes(type) && { type }),
    ...(typeof suiteId === 'string' && suiteId && { suiteId }),
    ...(typeof search === 'string' && search && {
      OR: ['title', 'code', 'module'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } })),
    }),
  };
};

router.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = paging(req.query);
  const sort = ['code', 'title', 'priority', 'status', 'createdAt'].includes(req.query.sort) ? req.query.sort : 'createdAt';
  const order = req.query.order === 'asc' ? 'asc' : 'desc';
  const where = filters(req);
  const [items, total] = await Promise.all([
    prisma.testCase.findMany({ where, skip, take, orderBy: [{ [sort]: order }, { id: 'asc' }] }),
    prisma.testCase.count({ where }),
  ]);
  ok(res, { items, total, page, pageSize });
});

router.post('/', async (req, res) => {
  const data = parse(schema, req.body);
  await checkSuite(req, data.suiteId);
  const [tc] = await createCases(req, [data]);
  ok(res, tc, 'Test case created successfully', 201);
});

const COLUMNS = ['title', 'module', 'description', 'preconditions', 'steps', 'testData', 'expectedResult', 'priority', 'type', 'requirementRef'];
// Cells starting with = + - @ would run as formulas in Excel.
const safeCell = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

router.get('/export', async (req, res) => {
  const cases = await prisma.testCase.findMany({ where: filters(req), orderBy: { code: 'asc' } });
  const rows = cases.map((tc) => Object.fromEntries(['code', ...COLUMNS, 'status', 'actualResult']
    .map((c) => [c, safeCell(c === 'steps' ? tc.steps.join('\n') : String(tc[c] ?? ''))])));
  res.type('text/csv').attachment(`${req.project.key}-test-cases.csv`)
    .send('\uFEFF' + Papa.unparse({ fields: ['code', ...COLUMNS, 'status', 'actualResult'], data: rows }));
});

router.post('/import', async (req, res) => {
  const { csv } = parse(z.object({ csv: z.string().min(1).max(900_000) }), req.body);
  const parsed = Papa.parse(csv.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  if (!parsed.data.length) throw new HttpError(400, 'The CSV has no data rows');
  if (parsed.data.length > 500) throw new HttpError(400, 'Import at most 500 rows at a time');
  const errors = [];
  const items = parsed.data.map((row, i) => {
    const clean = Object.fromEntries(COLUMNS.filter((c) => row[c]?.trim()).map((c) => [c, row[c].trim()]));
    if (clean.steps) clean.steps = clean.steps.split('\n').map((s) => s.trim()).filter(Boolean);
    for (const k of ['priority', 'type']) if (clean[k]) clean[k] = clean[k].toUpperCase();
    const result = schema.safeParse(clean);
    if (!result.success) errors.push(`Row ${i + 2}: ${result.error.issues.map((e) => `${e.path.join('.')} ${e.message}`).join(', ')}`);
    return result.data;
  });
  if (errors.length) throw new HttpError(400, `Nothing imported. ${errors.slice(0, 5).join(' | ')}`, errors);
  const created = await createCases(req, items);
  ok(res, { imported: created.length }, `Imported ${created.length} test cases`, 201);
});

router.get('/:id', async (req, res) => {
  const tc = await find(req);
  const requirements = await prisma.requirement.findMany({
    where: { testCases: { some: { id: tc.id } } }, select: { id: true, code: true, title: true }, orderBy: { code: 'asc' },
  });
  const executions = await prisma.testExecution.findMany({
    where: { testCaseId: tc.id }, orderBy: { executedAt: 'desc' }, include: { executedBy: { select: { name: true } } },
  });
  ok(res, { ...tc, executions, requirements });
});

router.patch('/:id', async (req, res) => {
  const tc = await find(req);
  const data = parse(schema.partial(), req.body);
  await checkSuite(req, data.suiteId);
  const updated = await prisma.testCase.update({
    where: { id: tc.id },
    data: { ...data, ...(data.requirementRef !== undefined && await requirementLink(prisma, req.project.id, data.requirementRef)) },
  });
  await logActivity(prisma, req, `Updated test case ${tc.code}`);
  ok(res, updated, 'Test case updated');
});

router.delete('/:id', async (req, res) => {
  const tc = await find(req);
  await prisma.testCase.delete({ where: { id: tc.id } });
  await logActivity(prisma, req, `Deleted test case ${tc.code}`);
  ok(res, null, 'Test case deleted');
});

router.post('/:id/duplicate', async (req, res) => {
  const tc = await find(req);
  const copy = Object.fromEntries([...COLUMNS, 'suiteId'].map((c) => [c, tc[c]]));
  const [created] = await createCases(req, [{ ...copy, title: `${tc.title} (copy)`.slice(0, 200) }]);
  ok(res, created, 'Test case duplicated', 201);
});

router.post('/:id/execute', async (req, res) => {
  const tc = await find(req);
  const data = parse(z.object({
    status: z.enum(['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED']),
    actualResult: z.string().max(5000).default(''),
    stepResults: z.array(z.enum(['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'])).max(50).default([]),
  }), req.body);
  if (data.status === 'PASSED' && data.stepResults.some((s) => s === 'FAILED' || s === 'BLOCKED')) {
    throw new HttpError(400, 'A test cannot pass while a step is failed or blocked');
  }
  if (data.status === 'FAILED' && !data.actualResult.trim()) throw new HttpError(400, 'Record the actual result for a failed test');
  const [execution] = await prisma.$transaction([
    prisma.testExecution.create({ data: { ...data, testCaseId: tc.id, executedById: req.user.id } }),
    prisma.testCase.update({ where: { id: tc.id }, data: { status: data.status, actualResult: data.actualResult } }),
  ]);
  await logActivity(prisma, req, `Executed ${tc.code}: ${data.status}`);
  ok(res, execution, 'Execution recorded', 201);
});

export default router;
