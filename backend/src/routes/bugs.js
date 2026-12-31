import { Router } from 'express';
import { fileSelect, rawFile, readFile, sendFile } from '../utils/attachments.js';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { checkCustom, customFilter, customSchema } from '../utils/caseContent.js';
import { connectionOf, jira, readIssue } from '../utils/jira.js';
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
/** Why testing missed a bug that a customer found. */
export const MISSED_REASONS = ['NO_TEST', 'NOT_RUN', 'TOO_SHALLOW', 'ENVIRONMENT', 'OTHER'];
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
  custom: customSchema,
  foundBy: z.enum(['TESTING', 'CUSTOMER']).optional(),
  missedReason: z.preprocess((v) => v || null, z.enum(MISSED_REASONS).nullable()).optional(),
  missedNote: text,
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

// Changes that are worth a line in the history. Long texts only say that they changed.
const TRACKED = ['title', 'status', 'resolution', 'severity', 'priority', 'module', 'environment', 'description', 'steps', 'expectedResult', 'actualResult', 'foundBy', 'missedReason'];
const LONG = ['description', 'steps', 'expectedResult', 'actualResult'];
const recordEvents = (db, req, bugId, events) => (events.length ? db.bugEvent.createMany({ data: events.map((e) => ({ bugId, userId: req.user.id, ...e })) }) : null);
const nameOf = async (id) => (id ? (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name || '' : '');

async function changesOf(bug, data) {
  const events = TRACKED.filter((k) => data[k] !== undefined && (data[k] ?? '') !== (bug[k] ?? ''))
    .map((field) => (LONG.includes(field) ? { field } : { field, from: bug[field] ?? '', to: data[field] ?? '' }));
  if (data.assigneeId !== undefined && data.assigneeId !== bug.assigneeId) events.push({ field: 'assignee', from: bug.assignee?.name || '', to: await nameOf(data.assigneeId) });
  return events;
}

const find = async (req) => {
  const bug = await prisma.bug.findFirst({
    where: { projectId: req.project.id, OR: [{ id: req.params.id }, { code: req.params.id }] },
    include: {
      ...include,
      comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true } } } },
      events: { orderBy: { createdAt: 'asc' }, take: 300, include: { user: { select: { name: true } } } },
      attachments: { orderBy: { createdAt: 'asc' }, select: fileSelect },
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
    ...customFilter(req.query.custom),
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

/** Also used by exploratory sessions. */
export async function createBug(req, body) {
  const data = parse(schema, body);
  await checkLinks(req, data);
  data.custom = await checkCustom(req.project.id, 'BUG', data.custom);
  const bug = await prisma.$transaction(async (tx) => {
    const { bugCounter } = await tx.project.update({ where: { id: req.project.id }, data: { bugCounter: { increment: 1 } } });
    const created = await tx.bug.create({
      data: {
        ...data, projectId: req.project.id, createdById: req.user.id,
        code: `${req.project.key}-BUG-${String(bugCounter).padStart(3, '0')}`,
        status: data.assigneeId ? 'ASSIGNED' : 'NEW',
      },
    });
    // Screenshots of the failed result come along with the bug.
    if (data.executionId) {
      for (const { fileName, mimeType, size, data: bytes } of await tx.executionAttachment.findMany({ where: { executionId: data.executionId } })) {
        await tx.bugAttachment.create({ data: { bugId: created.id, uploadedById: req.user.id, fileName, mimeType, size, data: bytes } });
      }
    }
    await logActivity(tx, req, `Reported ${created.code} (${created.severity})`);
    return created;
  });
  await notify({ userId: bug.assigneeId, actorId: req.user.id, type: 'bugAssigned', message: `${bug.code} "${bug.title}" was assigned to you`, link: `/bugs/${bug.code}` });
  return bug;
}
router.post('/', async (req, res) => ok(res, await createBug(req, req.body), 'Bug reported', 201));

/** Changes several bugs at once. A bug that cannot make the asked move is left as it is and counted as skipped. */
router.post('/bulk', async (req, res) => {
  const { ids, archive, ...data } = parse(z.object({
    ids: z.array(z.string()).min(1).max(500), archive: z.boolean().optional(), assigneeId: link, status: z.enum(STATUSES).optional(),
    severity: z.enum(SEVERITIES).optional(), priority: z.enum(PRIORITIES).optional(),
  }), req.body);
  if (!archive && !Object.values(data).some((v) => v !== undefined)) throw new HttpError(400, 'Choose what to change');
  await checkLinks(req, data);
  const bugs = await prisma.bug.findMany({ where: { id: { in: ids }, projectId: req.project.id, archivedAt: null }, include });
  let changed = 0;
  for (const bug of bugs) {
    const assignee = data.assigneeId !== undefined ? data.assigneeId : bug.assigneeId;
    if (data.status && (!TRANSITIONS[bug.status].includes(data.status) || (data.status === 'ASSIGNED' && !assignee))) continue;
    const changes = archive ? { archivedAt: new Date() } : { ...data, ...(data.status === 'CLOSED' && { resolution: 'FIXED' }), ...(data.status === 'REOPENED' && { resolution: null, duplicateOfId: null }) };
    await prisma.bug.update({ where: { id: bug.id }, data: changes });
    await recordEvents(prisma, req, bug.id, archive ? [{ field: 'archived', to: 'yes' }] : await changesOf(bug, changes));
    if (data.status) await notify({ userId: bug.createdById, actorId: req.user.id, type: 'bugStatus', message: `${bug.code} moved from ${words(bug.status)} to ${words(data.status)}`, link: `/bugs/${bug.code}` });
    changed += 1;
  }
  if (data.assigneeId && changed) await notify({ userId: data.assigneeId, actorId: req.user.id, type: 'bugAssigned', message: `${changed} bug${changed === 1 ? ' was' : 's were'} assigned to you in ${req.project.key}`, link: '/' });
  await logActivity(prisma, req, `${archive ? 'Archived' : 'Updated'} ${changed} bugs together`);
  ok(res, { changed, skipped: ids.length - changed }, 'Bugs updated');
});

router.get('/:id', async (req, res) => ok(res, await find(req)));

router.patch('/:id', async (req, res) => {
  const bug = await find(req);
  const data = parse(schema.partial().extend({ status: z.enum(STATUSES).optional(), resolution: z.enum(RESOLUTIONS).optional(), duplicateOf: z.string().trim().max(40).optional() }), req.body);
  await checkLinks(req, data);
  if (data.custom) data.custom = await checkCustom(req.project.id, 'BUG', data.custom);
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
  const events = await changesOf(bug, changes);
  await prisma.$transaction(async (tx) => { await tx.bug.update({ where: { id: bug.id }, data: changes }); await recordEvents(tx, req, bug.id, events); });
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
  await recordEvents(prisma, req, bug.id, [{ field: 'archived', to: 'yes' }]);
  await logActivity(prisma, req, `Archived ${bug.code}`);
  return ok(res, null, 'Bug archived');
});

router.post('/:id/restore', async (req, res) => {
  const bug = await find(req);
  await prisma.bug.update({ where: { id: bug.id }, data: { archivedAt: null } });
  await recordEvents(prisma, req, bug.id, [{ field: 'archived', from: 'yes' }]);
  await logActivity(prisma, req, `Restored ${bug.code}`);
  ok(res, await find(req), 'Bug restored');
});

/** Creates this bug in Jira, or links an issue that is already there ({ issue: 'SHOP-12' or its address }). */
router.post('/:id/jira', async (req, res) => {
  const bug = await find(req);
  const { issue } = parse(z.object({ issue: z.string().trim().max(500).optional() }), req.body ?? {});
  if (bug.jiraKey) throw new HttpError(409, `${bug.code} is already linked to ${bug.jiraKey}`);
  const c = await connectionOf(req.project.id);
  let key = issue?.match(/(?:^|\/|=)([A-Z][A-Z0-9_]+-\d+)(?:$|[?#&/])/i)?.[1].toUpperCase();
  if (issue && !key) throw new HttpError(400, 'Enter an issue key such as SHOP-12, or the address of the issue');
  if (!key) {
    const parts = [['', bug.description], ['Steps to reproduce', bug.steps], ['Expected', bug.expectedResult], ['Actual', bug.actualResult],
      ['Severity', words(bug.severity)], ['Environment', [bug.environment, bug.execution?.build && `build ${bug.execution.build}`].filter(Boolean).join(', ')]];
    const created = await jira(c, 'POST', '/issue', { fields: {
      project: { key: c.projectKey }, issuetype: { name: c.issueType }, summary: `${bug.title} (${bug.code})`.slice(0, 250),
      description: `${parts.filter(([, v]) => v).map(([k, v]) => (k ? `${k}:\n${v}` : v)).join('\n\n')}\n\nReported in Plimsure: ${config.clientOrigin}/bugs/${bug.code}`,
    } });
    key = created.key;
  }
  // The issue exists now, so its key is kept even when reading its status fails.
  const found = await readIssue(c, key).catch((error) => { if (issue) throw error; return { jiraKey: key, jiraUrl: `${c.baseUrl}/browse/${key}`, jiraStatus: '', jiraCheckedAt: new Date() }; });
  await prisma.bug.update({ where: { id: bug.id }, data: found });
  await recordEvents(prisma, req, bug.id, [{ field: 'jira', to: found.jiraKey }]);
  await logActivity(prisma, req, `${issue ? 'Linked' : 'Created'} ${found.jiraKey} in Jira for ${bug.code}`);
  ok(res, await find(req), `${found.jiraKey} ${issue ? 'linked' : 'created in Jira'}`, 201);
});

/** Reads the status of the Jira issue again. */
router.post('/:id/jira/refresh', async (req, res) => {
  const bug = await find(req);
  if (!bug.jiraKey) throw new HttpError(409, 'This bug has no Jira issue');
  await prisma.bug.update({ where: { id: bug.id }, data: await readIssue(await connectionOf(req.project.id), bug.jiraKey) });
  ok(res, await find(req), 'Jira status updated');
});

router.delete('/:id/jira', async (req, res) => {
  const bug = await find(req);
  await prisma.bug.update({ where: { id: bug.id }, data: { jiraKey: null, jiraUrl: null, jiraStatus: null, jiraCheckedAt: null } });
  await recordEvents(prisma, req, bug.id, [{ field: 'jira', from: bug.jiraKey || '' }]);
  ok(res, await find(req), 'Link removed. The issue stays in Jira');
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
    prisma.bugEvent.create({ data: { bugId: bug.id, userId: req.user.id, field: 'status', from: bug.status, to: status } }),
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
  const { body, mentions } = parse(z.object({ body: z.string().trim().min(1).max(2000), mentions: z.array(z.string()).max(20).default([]) }), req.body);
  const comment = await prisma.bugComment.create({ data: { body, bugId: bug.id, authorId: req.user.id } });
  const members = new Set((await prisma.projectMember.findMany({ where: { projectId: req.project.id }, select: { userId: true } })).map((m) => m.userId));
  const mentioned = new Set(mentions.filter((id) => members.has(id)));
  const link = `/bugs/${bug.code}`;
  const says = `${body.replace(/\s+/g, ' ').slice(0, 120)}${body.length > 120 ? '…' : ''}`;
  for (const userId of mentioned) await notify({ userId, actorId: req.user.id, type: 'mention', message: `${req.user.name} mentioned you on ${bug.code}: ${says}`, link });
  // Everyone already part of this bug hears about it once, as long as they can still open the project.
  for (const userId of new Set([bug.createdById, bug.assigneeId, ...bug.comments.map((c) => c.author.id)])) {
    if (members.has(userId) && !mentioned.has(userId)) await notify({ userId, actorId: req.user.id, type: 'bugComment', message: `${req.user.name} commented on ${bug.code}: ${says}`, link });
  }
  ok(res, comment, 'Comment added', 201);
});

// ---- attachments (screenshots, logs, PDFs) ----
router.post('/:id/attachments', rawFile, async (req, res) => {
  const bug = await find(req);
  const file = readFile(req, bug.attachments.length, 'A bug');
  const attachment = await prisma.bugAttachment.create({ data: { ...file, bugId: bug.id, uploadedById: req.user.id }, select: fileSelect });
  await logActivity(prisma, req, `Attached ${file.fileName} to ${bug.code}`);
  ok(res, attachment, 'File attached', 201);
});

router.get('/:id/attachments/:attachmentId', async (req, res) => {
  const bug = await find(req);
  sendFile(req, res, await prisma.bugAttachment.findFirst({ where: { id: req.params.attachmentId, bugId: bug.id } }));
});

router.delete('/:id/attachments/:attachmentId', async (req, res) => {
  const bug = await find(req);
  const { count } = await prisma.bugAttachment.deleteMany({ where: { id: req.params.attachmentId, bugId: bug.id } });
  if (!count) throw new HttpError(404, 'Attachment not found');
  ok(res, null, 'Attachment deleted');
});

export default router;
