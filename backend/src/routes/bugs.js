import express, { Router } from 'express';
import { detectType, safeFileName } from '../utils/files.js';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { HttpError, ok, parse, paging } from '../utils/http.js';

const router = Router({ mergeParams: true });
const STATUSES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'VERIFIED', 'CLOSED', 'REOPENED'];
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];

export const TRANSITIONS = {
  NEW: ['ASSIGNED'],
  ASSIGNED: ['IN_PROGRESS'],
  IN_PROGRESS: ['FIXED'],
  FIXED: ['RETEST', 'REOPENED'],
  RETEST: ['VERIFIED', 'REOPENED'],
  VERIFIED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['ASSIGNED', 'IN_PROGRESS'],
};

// Why a bug was closed. Anything except FIXED can be chosen at any open status.
export const RESOLUTIONS = ['FIXED', 'DUPLICATE', 'NOT_A_BUG', 'WONT_FIX', 'CANNOT_REPRODUCE'];

const text = z.string().max(5000).optional();
const link = z.preprocess((v) => v || null, z.string().nullable()).optional();
const schema = z.object({
  title: z.string().trim().min(3).max(200),
  description: text, steps: text, expectedResult: text, actualResult: text,
  module: z.string().max(100).optional(),
  environment: z.string().max(100).optional(),
  severity: z.enum(SEVERITIES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  assigneeId: link,
  testCaseId: link,
  executionId: link,
});

const words = (v) => v.toLowerCase().replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

const checkLinks = async (req, { assigneeId, testCaseId, executionId }) => {
  const projectId = req.project.id;
  if (assigneeId && !(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: assigneeId } } }))) {
    throw new HttpError(400, 'Assignee must be a project member');
  }
  if (testCaseId && !(await prisma.testCase.findFirst({ where: { id: testCaseId, projectId } }))) {
    throw new HttpError(400, 'Test case does not belong to this project');
  }
  if (executionId && !(await prisma.testExecution.findFirst({ where: { id: executionId, testCase: { projectId } } }))) {
    throw new HttpError(400, 'Test result does not belong to this project');
  }
};

const include = {
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  testCase: { select: { id: true, code: true, title: true, status: true, archivedAt: true } },
  execution: { select: { id: true, build: true, environment: true, executedAt: true, run: { select: { code: true, name: true } } } },
  duplicateOf: { select: { id: true, code: true, title: true } },
};

const find = async (req) => {
  const bug = await prisma.bug.findFirst({
    where: { projectId: req.project.id, OR: [{ id: req.params.id }, { code: req.params.id }] },
    include: {
      ...include,
      comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { name: true } } } },
      attachments: { orderBy: { createdAt: 'asc' }, select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } } },
    },
  });
  if (!bug) throw new HttpError(404, 'Bug not found');
  return { ...bug, nextStatuses: TRANSITIONS[bug.status] };
};

router.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = paging(req.query);
  const { search, status, severity, priority } = req.query;
  const where = {
    projectId: req.project.id,
    archivedAt: req.query.archived === '1' ? { not: null } : null,
    ...(STATUSES.includes(status) && { status }),
    ...(SEVERITIES.includes(severity) && { severity }),
    ...(PRIORITIES.includes(priority) && { priority }),
    ...(typeof search === 'string' && search && {
      OR: ['title', 'code', 'module'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } })),
    }),
  };
  const sort = ['code', 'severity', 'priority', 'status', 'createdAt'].includes(req.query.sort) ? req.query.sort : 'createdAt';
  const [items, total] = await Promise.all([
    prisma.bug.findMany({ where, skip, take, include, orderBy: [{ [sort]: req.query.order === 'asc' ? 'asc' : 'desc' }, { id: 'asc' }] }),
    prisma.bug.count({ where }),
  ]);
  ok(res, { items, total, page, pageSize });
});

router.post('/', async (req, res) => {
  const data = parse(schema, req.body);
  await checkLinks(req, data);
  const bug = await prisma.$transaction(async (tx) => {
    const { bugCounter } = await tx.project.update({ where: { id: req.project.id }, data: { bugCounter: { increment: 1 } } });
    const created = await tx.bug.create({
      data: {
        ...data, projectId: req.project.id, createdById: req.user.id,
        code: `${req.project.key}-BUG-${String(bugCounter).padStart(3, '0')}`,
        status: data.assigneeId ? 'ASSIGNED' : 'NEW',
      },
    });
    await logActivity(tx, req, `Reported ${created.code} (${created.severity})`);
    return created;
  });
  await notify({ userId: bug.assigneeId, actorId: req.user.id, type: 'bugAssigned', message: `${bug.code} "${bug.title}" was assigned to you`, link: `/bugs/${bug.code}` });
  ok(res, bug, 'Bug reported', 201);
});

router.get('/:id', async (req, res) => ok(res, await find(req)));

router.patch('/:id', async (req, res) => {
  const bug = await find(req);
  const data = parse(schema.partial().extend({ status: z.enum(STATUSES).optional(), resolution: z.enum(RESOLUTIONS).optional(), duplicateOf: z.string().trim().max(40).optional() }), req.body);
  await checkLinks(req, data);
  const { duplicateOf, ...changes } = data;
  if (data.resolution && data.resolution !== 'FIXED') {
    // Closing without a fix: allowed from any open status, with the reason recorded.
    if (bug.status === 'CLOSED') throw new HttpError(409, 'This bug is already closed');
    changes.status = 'CLOSED';
    if (data.resolution === 'DUPLICATE') {
      const original = duplicateOf && await prisma.bug.findFirst({ where: { projectId: req.project.id, code: duplicateOf.toUpperCase(), id: { not: bug.id } } });
      if (!original) throw new HttpError(400, 'Enter the ID of the other bug, for example ' + `${req.project.key}-BUG-001`);
      changes.duplicateOfId = original.id;
    }
  } else if (data.status && data.status !== bug.status) {
    if (!TRANSITIONS[bug.status].includes(data.status)) throw new HttpError(409, `Cannot move a bug from ${bug.status} to ${data.status}`);
    const assignee = data.assigneeId !== undefined ? data.assigneeId : bug.assigneeId;
    if (data.status === 'ASSIGNED' && !assignee) throw new HttpError(400, 'Choose an assignee first');
    if (data.status === 'CLOSED') changes.resolution = 'FIXED';
    if (data.status === 'REOPENED') { changes.resolution = null; changes.duplicateOfId = null; }
  }
  await prisma.bug.update({ where: { id: bug.id }, data: changes });
  if (data.assigneeId && data.assigneeId !== bug.assigneeId) {
    await notify({ userId: data.assigneeId, actorId: req.user.id, type: 'bugAssigned', message: `${bug.code} "${bug.title}" was assigned to you`, link: `/bugs/${bug.code}` });
  }
  const moved = changes.status && changes.status !== bug.status;
  if (moved) {
    const why = changes.resolution && changes.resolution !== 'FIXED' ? ` (${words(changes.resolution)})` : '';
    const retest = changes.status === 'FIXED' && bug.testCase ? `. Run ${bug.testCase.code} again to check the fix` : '';
    await notify({ userId: bug.createdById, actorId: req.user.id, type: 'bugStatus', message: `${bug.code} moved from ${words(bug.status)} to ${words(changes.status)}${why}${retest}`, link: `/bugs/${bug.code}` });
  }
  await logActivity(prisma, req, moved ? `${bug.code}: ${bug.status} → ${changes.status}` : `Updated ${bug.code}`);
  ok(res, await find(req), 'Bug updated');
});

router.delete('/:id', async (req, res) => {
  const bug = await find(req);
  if (req.query.permanent === '1') {
    ownerOrAdmin(req);
    if (!bug.archivedAt) throw new HttpError(409, 'Archive the bug before deleting it for good');
    await prisma.bug.delete({ where: { id: bug.id } });
    await logActivity(prisma, req, `Deleted ${bug.code} for good`);
    return ok(res, null, 'Bug deleted for good');
  }
  await prisma.bug.update({ where: { id: bug.id }, data: { archivedAt: new Date() } });
  await logActivity(prisma, req, `Archived ${bug.code}`);
  return ok(res, null, 'Bug archived');
});

router.post('/:id/restore', async (req, res) => {
  const bug = await find(req);
  await prisma.bug.update({ where: { id: bug.id }, data: { archivedAt: null } });
  await logActivity(prisma, req, `Restored ${bug.code}`);
  ok(res, await find(req), 'Bug restored');
});

/** Ends the retest: the linked test passed, so the bug is verified; or it failed again, so the bug is reopened. */
router.post('/:id/retest', async (req, res) => {
  const bug = await find(req);
  const { executionId } = parse(z.object({ executionId: z.string() }), req.body);
  if (!['FIXED', 'RETEST'].includes(bug.status)) throw new HttpError(409, `${bug.code} is not waiting for a retest`);
  const result = await prisma.testExecution.findFirst({ where: { id: executionId, testCaseId: bug.testCaseId || '' }, include: { testCase: { select: { code: true } }, run: { select: { code: true } } } });
  if (!result || !['PASSED', 'FAILED'].includes(result.status)) throw new HttpError(400, 'Choose a passed or failed result of the linked test case');
  const passed = result.status === 'PASSED';
  const status = passed ? 'VERIFIED' : 'REOPENED';
  await prisma.$transaction([
    prisma.bug.update({ where: { id: bug.id }, data: { status } }),
    prisma.bugComment.create({ data: { bugId: bug.id, authorId: req.user.id,
      body: `Retest ${passed ? 'passed' : 'failed'}: ${result.testCase.code}${result.run ? ` in ${result.run.code}` : ''}${result.build ? `, build ${result.build}` : ''}${result.environment ? `, ${result.environment}` : ''}.${result.actualResult ? ` Actual result: ${result.actualResult}` : ''}`.slice(0, 2000) } }),
  ]);
  for (const userId of new Set([bug.createdById, bug.assigneeId])) {
    await notify({ userId, actorId: req.user.id, type: 'bugStatus', message: `${bug.code} ${passed ? 'passed its retest and is verified' : 'failed its retest and was reopened'}`, link: `/bugs/${bug.code}` });
  }
  await logActivity(prisma, req, `${bug.code}: ${bug.status} → ${status} after retest`);
  ok(res, await find(req), passed ? `${bug.code} verified` : `${bug.code} reopened`);
});

router.post('/:id/comments', async (req, res) => {
  const bug = await find(req);
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
  ok(res, await prisma.bugComment.create({ data: { body, bugId: bug.id, authorId: req.user.id } }), 'Comment added', 201);
});

// ---- attachments (screenshots, logs, PDFs) ----
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 10;

router.post('/:id/attachments', express.raw({ type: () => true, limit: MAX_BYTES }), async (req, res) => {
  const bug = await find(req);
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!data.length) throw new HttpError(400, 'The file is empty');
  const fileName = safeFileName(decodeURIComponent(req.get('x-file-name') || 'file'));
  const mimeType = detectType(data, fileName);
  if (!mimeType) throw new HttpError(415, 'Allowed files: PNG, JPEG, GIF, WebP, PDF, and text files (.txt, .log, .csv, .json, .md, .har, .xml)');
  if (bug.attachments.length >= MAX_FILES) throw new HttpError(409, `A bug can have at most ${MAX_FILES} attachments`);
  const attachment = await prisma.bugAttachment.create({
    data: { bugId: bug.id, fileName, mimeType, size: data.length, data, uploadedById: req.user.id },
    select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true },
  });
  await logActivity(prisma, req, `Attached ${fileName} to ${bug.code}`);
  ok(res, attachment, 'File attached', 201);
});

router.get('/:id/attachments/:attachmentId', async (req, res) => {
  const bug = await find(req);
  const file = await prisma.bugAttachment.findFirst({ where: { id: req.params.attachmentId, bugId: bug.id } });
  if (!file) throw new HttpError(404, 'Attachment not found');
  const inline = file.mimeType.startsWith('image/') && req.query.download !== '1';
  res.set({
    'Content-Type': file.mimeType.startsWith('text/') ? `${file.mimeType}; charset=utf-8` : file.mimeType,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${file.fileName.replace(/"/g, '')}"`,
    'Cache-Control': 'private, max-age=300',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  });
  res.send(Buffer.from(file.data));
});

router.delete('/:id/attachments/:attachmentId', async (req, res) => {
  const bug = await find(req);
  const { count } = await prisma.bugAttachment.deleteMany({ where: { id: req.params.attachmentId, bugId: bug.id } });
  if (!count) throw new HttpError(404, 'Attachment not found');
  ok(res, null, 'Attachment deleted');
});

export default router;
