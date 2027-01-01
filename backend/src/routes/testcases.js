import { Router } from 'express';
import Papa from 'papaparse';
import { z } from 'zod';
import { prisma } from '../db.js';
import { isOwnerOrAdmin, logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { HttpError, ok, parse, paging } from '../utils/http.js';
import { fileSelect, rawFile, readFile, sendFile } from '../utils/attachments.js';
import { suiteFilter } from '../utils/suites.js';
import { recordResult, resultSchema } from '../utils/results.js';
import { changeCase, checkCustom, customFilter, customSchema, dataTableSchema, expandSteps } from '../utils/caseContent.js';
import { isUnstable } from '../utils/unstable.js';
import history from './caseHistory.js';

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
  stepExpected: z.array(z.string().trim().max(1000)).max(50).optional(), // same order as steps; empty where a step has none
  expectedResult: z.string().trim().min(1).max(5000),
  priority: z.enum(PRIORITIES).optional(),
  type: z.enum(TYPES).optional(),
  requirementRef: z.string().max(50).optional(),
  suiteId: z.preprocess((v) => v || null, z.string().nullable()).optional(),
  dataTable: dataTableSchema.optional(),
  custom: customSchema,
});

export const checkSuite = async (req, suiteId) => {
  if (suiteId && !(await prisma.testSuite.findFirst({ where: { id: suiteId, projectId: req.project.id } }))) {
    throw new HttpError(400, 'Suite does not belong to this project');
  }
};

// Opened by id or by code (SHOP-TC-001), so links can use the readable one.
const find = async (req) => {
  const tc = await prisma.testCase.findFirst({ where: { projectId: req.project.id, OR: [{ id: req.params.id }, { code: req.params.id }] } });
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

/** Things worth telling the user after saving. They never block the save. */
const warningsFor = async (req, tc) => {
  const warnings = [];
  const ref = tc.requirementRef?.trim().toUpperCase();
  if (ref && !(await prisma.requirement.findUnique({ where: { projectId_code: { projectId: req.project.id, code: ref } }, select: { id: true } }))) {
    warnings.push(`Requirement ${ref} does not exist in ${req.project.key}, so no link was made`);
  }
  const twin = await prisma.testCase.findFirst({ where: { projectId: req.project.id, archivedAt: null, id: { not: tc.id }, title: { equals: tc.title, mode: 'insensitive' } }, select: { code: true } });
  if (twin) warnings.push(`${twin.code} already has the same title`);
  return warnings;
};

const filters = async (req) => {
  const { search, status, priority, type, suiteId, review } = req.query;
  return {
    projectId: req.project.id,
    archivedAt: req.query.archived === '1' ? { not: null } : null,
    ...(req.query.recheck === '1' && { recheck: { not: '' } }),
    ...(STATUSES.includes(status) && { status }),
    ...(PRIORITIES.includes(priority) && { priority }),
    ...(TYPES.includes(type) && { type }),
    ...customFilter(req.query.custom),
    ...(['IN_REVIEW', 'APPROVED', 'CHANGES'].includes(review) && { reviewState: review }),
    ...(review === 'DRAFT' && { reviewState: null }),
    ...(typeof suiteId === 'string' && suiteId && await suiteFilter(req.project.id, suiteId)),
    ...(typeof search === 'string' && search && {
      OR: ['title', 'code', 'module'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } })),
    }),
  };
};

router.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = paging(req.query);
  const sort = ['code', 'title', 'priority', 'status', 'createdAt'].includes(req.query.sort) ? req.query.sort : 'createdAt';
  const order = req.query.order === 'asc' ? 'asc' : 'desc';
  const where = await filters(req);
  const [items, total] = await Promise.all([
    prisma.testCase.findMany({ where, skip, take, orderBy: [{ [sort]: order }, { id: 'asc' }] }),
    prisma.testCase.count({ where }),
  ]);
  ok(res, { items, total, page, pageSize });
});

router.post('/', async (req, res) => {
  const data = parse(schema, req.body);
  await checkSuite(req, data.suiteId);
  data.custom = await checkCustom(req.project.id, 'CASE', data.custom);
  const [tc] = await createCases(req, [data]);
  ok(res, { ...tc, warnings: await warningsFor(req, tc) }, 'Test case created successfully', 201);
});

const COLUMNS = ['title', 'module', 'description', 'preconditions', 'steps', 'stepExpected', 'testData', 'expectedResult', 'priority', 'type', 'requirementRef'];
// Cells starting with = + - @ would run as formulas in Excel.
const safeCell = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

router.get('/export', async (req, res) => {
  const cases = await expandSteps(req.project.id, await prisma.testCase.findMany({ where: await filters(req), orderBy: { code: 'asc' } }));
  const own = await prisma.customField.findMany({ where: { projectId: req.project.id, entity: 'CASE' }, orderBy: { position: 'asc' } });
  const rows = cases.map((tc) => Object.fromEntries([...['code', ...COLUMNS, 'status', 'actualResult']
    .map((c) => [c, safeCell(['steps', 'stepExpected'].includes(c) ? tc[c].join('\n') : String(tc[c] ?? ''))]),
  ...own.map((f) => [f.name, safeCell(String(tc.custom[f.id] ?? ''))])]));
  res.type('text/csv').attachment(`${req.project.key}-test-cases.csv`)
    .send('\uFEFF' + Papa.unparse({ fields: ['code', ...COLUMNS, 'status', 'actualResult', ...own.map((f) => f.name)], data: rows }));
});

router.post('/import', async (req, res) => {
  // rows: test cases already matched to QASaathi's fields by the import window. csv: a file with QASaathi's own headings.
  const { csv, rows, dryRun } = parse(z.object({ csv: z.string().min(1).max(900_000).optional(), rows: z.array(z.record(z.string(), z.any())).min(1).max(500).optional(), dryRun: z.boolean().default(false) }), req.body);
  if (rows) {
    const errors = [];
    const items = rows.map(({ row, ...data }, i) => {
      const result = schema.safeParse(data);
      if (!result.success) errors.push(`Row ${row ?? i + 2}: ${result.error.issues.map((e) => `${e.path.join('.')} ${e.message}`).join(', ')}`);
      return result.data;
    });
    if (errors.length) throw new HttpError(400, `Nothing imported. ${errors.slice(0, 5).join(' | ')}`, errors);
    if (dryRun) return ok(res, { valid: items.length }, 'Ready to import');
    const saved = await createCases(req, items);
    return ok(res, { imported: saved.length }, `Imported ${saved.length} test cases`, 201);
  }
  if (!csv) throw new HttpError(400, 'Send csv or rows');
  const parsed = Papa.parse(csv.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  if (!parsed.data.length) throw new HttpError(400, 'The CSV has no data rows');
  if (parsed.data.length > 500) throw new HttpError(400, 'Import at most 500 rows at a time');
  const errors = [];
  const items = parsed.data.map((row, i) => {
    const clean = Object.fromEntries(COLUMNS.filter((c) => row[c]?.trim()).map((c) => [c, row[c].trim()]));
    if (clean.steps) clean.steps = clean.steps.split('\n').map((s) => s.trim()).filter(Boolean);
    if (clean.stepExpected) clean.stepExpected = clean.stepExpected.split('\n').map((s) => s.trim());
    for (const k of ['priority', 'type']) if (clean[k]) clean[k] = clean[k].toUpperCase();
    const result = schema.safeParse(clean);
    if (!result.success) errors.push(`Row ${i + 2}: ${result.error.issues.map((e) => `${e.path.join('.')} ${e.message}`).join(', ')}`);
    return result.data;
  });
  if (errors.length) throw new HttpError(400, `Nothing imported. ${errors.slice(0, 5).join(' | ')}`, errors);
  const created = await createCases(req, items);
  ok(res, { imported: created.length }, `Imported ${created.length} test cases`, 201);
});

/** Changes several test cases at once: move to a suite, change priority, type or module, archive or restore. */
router.post('/bulk', async (req, res) => {
  const { ids, archive, ...data } = parse(z.object({
    ids: z.array(z.string()).min(1).max(1000), archive: z.boolean().optional(), suiteId: schema.shape.suiteId,
    priority: z.enum(PRIORITIES).optional(), type: z.enum(TYPES).optional(), module: z.string().trim().max(100).optional(),
  }), req.body);
  if (archive === undefined && !Object.values(data).some((v) => v !== undefined)) throw new HttpError(400, 'Choose what to change');
  await checkSuite(req, data.suiteId);
  const { count } = await prisma.testCase.updateMany({
    where: { id: { in: ids }, projectId: req.project.id, ...(archive !== undefined && { archivedAt: archive ? null : { not: null } }) },
    data: archive === undefined ? data : { archivedAt: archive ? new Date() : null },
  });
  await logActivity(prisma, req, `${archive ? 'Archived' : archive === false ? 'Restored' : 'Updated'} ${count} test cases together`);
  ok(res, { changed: count }, `${count} test cases changed`);
});

// ---- screenshots and files of a result ----
const findResult = async (req) => {
  const result = await prisma.testExecution.findFirst({ where: { id: req.params.resultId, testCase: { projectId: req.project.id } }, include: { testCase: { select: { code: true } }, run: { select: { state: true, code: true } }, _count: { select: { attachments: true } } } });
  if (!result) throw new HttpError(404, 'Test result not found');
  return result;
};
const canChange = (result) => { if (result.run?.state === 'CLOSED') throw new HttpError(409, `${result.run.code} is closed. Reopen it to change results`); };

router.post('/results/:resultId/attachments', rawFile, async (req, res) => {
  const result = await findResult(req);
  canChange(result);
  const file = readFile(req, result._count.attachments, 'A result');
  const attachment = await prisma.executionAttachment.create({ data: { ...file, executionId: result.id, uploadedById: req.user.id }, select: fileSelect });
  await logActivity(prisma, req, `Attached ${file.fileName} to a result of ${result.testCase.code}`);
  ok(res, attachment, 'File attached', 201);
});
router.get('/results/:resultId/attachments/:attachmentId', async (req, res) => {
  const result = await findResult(req);
  sendFile(req, res, await prisma.executionAttachment.findFirst({ where: { id: req.params.attachmentId, executionId: result.id } }));
});
router.delete('/results/:resultId/attachments/:attachmentId', async (req, res) => {
  const result = await findResult(req);
  canChange(result);
  const { count } = await prisma.executionAttachment.deleteMany({ where: { id: req.params.attachmentId, executionId: result.id, ...(!isOwnerOrAdmin(req) && { uploadedById: req.user.id }) } });
  if (!count) throw new HttpError(404, 'Attachment not found, or added by someone else');
  ok(res, null, 'Attachment deleted');
});

router.use(history);

router.get('/:id', async (req, res) => {
  const [tc] = await expandSteps(req.project.id, [await find(req)]);
  const requirements = await prisma.requirement.findMany({
    where: { testCases: { some: { id: tc.id } } }, select: { id: true, code: true, title: true }, orderBy: { code: 'asc' },
  });
  const [executions, bugs, reviews, reviewer] = await Promise.all([
    prisma.testExecution.findMany({
      where: { testCaseId: tc.id }, orderBy: { executedAt: 'desc' }, take: 100,
      include: { executedBy: { select: { name: true } }, run: { select: { code: true, name: true, state: true } }, attachments: { select: fileSelect, orderBy: { createdAt: 'asc' } } },
    }),
    prisma.bug.findMany({ where: { testCaseId: tc.id, archivedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, code: true, title: true, status: true, severity: true } }),
    prisma.caseReview.findMany({ where: { testCaseId: tc.id }, orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { id: true, name: true } } } }),
    tc.reviewerId ? prisma.user.findUnique({ where: { id: tc.reviewerId }, select: { id: true, name: true } }) : null,
  ]);
  ok(res, { ...tc, executions, requirements, bugs, reviews, reviewer, unstable: await isUnstable(tc.id) });
});

router.patch('/:id', async (req, res) => {
  const tc = await find(req);
  const data = parse(schema.partial(), req.body);
  await checkSuite(req, data.suiteId);
  if (data.custom) data.custom = await checkCustom(req.project.id, 'CASE', data.custom);
  // Results recorded before this point keep the old version number and their own copy of the steps.
  const link = data.requirementRef !== undefined ? await requirementLink(prisma, req.project.id, data.requirementRef) : {};
  const updated = await prisma.$transaction((tx) => changeCase(tx, req.project, tc, { ...data, ...link }, req.user.id));
  await logActivity(prisma, req, `Updated test case ${tc.code}`);
  ok(res, { ...updated, warnings: await warningsFor(req, updated) }, 'Test case updated');
});

// Delete moves a test case to the archive, so its results stay. Only the project creator or an admin can remove it for good.
router.delete('/:id', async (req, res) => {
  const tc = await find(req);
  if (req.query.permanent === '1') {
    ownerOrAdmin(req);
    if (!tc.archivedAt) throw new HttpError(409, 'Archive the test case before deleting it for good');
    await prisma.testCase.delete({ where: { id: tc.id } });
    await logActivity(prisma, req, `Deleted test case ${tc.code} and its results for good`);
    return ok(res, null, 'Test case deleted for good');
  }
  await prisma.testCase.update({ where: { id: tc.id }, data: { archivedAt: new Date() } });
  await logActivity(prisma, req, `Archived test case ${tc.code}`);
  return ok(res, null, 'Test case archived');
});

/** "It is still right": the changed requirement needs no change in this test case. */
router.post('/:id/checked', async (req, res) => {
  const tc = await find(req);
  if (tc.recheck) {
    await prisma.testCase.update({ where: { id: tc.id }, data: { recheck: '' } });
    await logActivity(prisma, req, `Checked ${tc.code} after ${tc.recheck.split(' ').join(', ')} changed: still right`);
  }
  ok(res, null, 'Marked as checked');
});

router.post('/:id/restore', async (req, res) => {
  const tc = await find(req);
  await prisma.testCase.update({ where: { id: tc.id }, data: { archivedAt: null } });
  await logActivity(prisma, req, `Restored test case ${tc.code}`);
  ok(res, null, 'Test case restored');
});

router.post('/:id/duplicate', async (req, res) => {
  const tc = await find(req);
  const copy = Object.fromEntries([...COLUMNS, 'suiteId', 'dataTable', 'custom'].map((c) => [c, tc[c]]));
  const [created] = await createCases(req, [{ ...copy, title: `${tc.title} (copy)`.slice(0, 200) }]);
  ok(res, created, 'Test case duplicated', 201);
});

router.post('/:id/execute', async (req, res) => {
  const tc = await find(req);
  ok(res, await recordResult(req, tc, parse(resultSchema, req.body)), 'Execution recorded', 201);
});

export default router;
