// Exploratory testing sessions: a goal, a time box, and notes that become bugs or test cases.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { isOwnerOrAdmin, logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { MAX_FILES, rawFile, readFile, sendFile } from '../utils/attachments.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { createBug } from './bugs.js';
import { createCases } from './testcases.js';

const router = Router({ mergeParams: true });
const text = (max) => z.string().trim().max(max);
const schema = z.object({
  charter: text(500).min(3), area: text(100).optional(), minutes: z.coerce.number().int().min(5).max(480).optional(),
  build: text(100).optional(), environment: text(100).optional(), releaseId: z.preprocess((v) => v || null, z.string().nullable()).optional(), summary: text(5000).optional(),
});
const noteSchema = z.object({ kind: z.enum(['NOTE', 'PROBLEM', 'QUESTION', 'IDEA']).optional(), text: text(5000).min(1) });
const file = { id: true, fileName: true, mimeType: true, size: true };
/** Seconds of testing so far, without the pauses. */
export const elapsed = (s) => s.elapsedSec + (s.runningSince ? Math.max(0, Math.round((Date.now() - s.runningSince.getTime()) / 1000)) : 0);

const find = async (req) => {
  const s = await prisma.exploreSession.findFirst({
    where: { projectId: req.project.id, OR: [{ id: req.params.id }, { code: req.params.id }] },
    include: {
      createdBy: { select: { id: true, name: true } }, release: { select: { id: true, name: true } },
      notes: { orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } }, files: { select: file }, bug: { select: { code: true, title: true, status: true } }, testCase: { select: { code: true, title: true } } } },
    },
  });
  if (!s) throw new HttpError(404, 'Session not found');
  return s;
};
const show = (s) => ({ ...s, elapsedSec: elapsed(s), runningSince: undefined });
const checkRelease = async (req, id) => { if (id && !(await prisma.release.findFirst({ where: { id, projectId: req.project.id } }))) throw new HttpError(400, 'Release does not belong to this project'); };
const mine = (req, s) => { if (s.createdBy.id !== req.user.id && !isOwnerOrAdmin(req)) throw new HttpError(403, 'Only the person who started the session or a project lead can do this'); };
const findNote = (s, id) => { const n = s.notes.find((x) => x.id === id); if (!n) throw new HttpError(404, 'Note not found'); return n; };
const mustBeOpen = (s) => { if (s.state === 'DONE') throw new HttpError(409, `${s.code} is finished. Continue it to add notes`); };

router.get('/', async (req, res) => {
  const list = await prisma.exploreSession.findMany({
    where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, take: 200,
    include: { createdBy: { select: { id: true, name: true } }, release: { select: { name: true } }, notes: { select: { kind: true, bugId: true, testCaseId: true } } },
  });
  ok(res, list.map(({ notes, ...s }) => ({ ...show(s), notes: notes.length, bugs: notes.filter((n) => n.bugId).length, cases: notes.filter((n) => n.testCaseId).length })));
});

router.post('/', async (req, res) => {
  const data = parse(schema, req.body);
  await checkRelease(req, data.releaseId);
  const s = await prisma.$transaction(async (tx) => {
    const { sesCounter } = await tx.project.update({ where: { id: req.project.id }, data: { sesCounter: { increment: 1 } } });
    return tx.exploreSession.create({ data: { ...data, environment: data.environment || req.project.environment, projectId: req.project.id, createdById: req.user.id, runningSince: new Date(), code: `${req.project.key}-SES-${String(sesCounter).padStart(3, '0')}` } });
  });
  await logActivity(prisma, req, `Started exploratory session ${s.code}`);
  ok(res, show(s), `${s.code} started`, 201);
});

router.get('/:id', async (req, res) => ok(res, show(await find(req))));

router.patch('/:id', async (req, res) => {
  const s = await find(req);
  mine(req, s);
  const data = parse(schema.partial(), req.body);
  await checkRelease(req, data.releaseId);
  await prisma.exploreSession.update({ where: { id: s.id }, data });
  ok(res, show(await find(req)), 'Session saved');
});

router.post('/:id/state', async (req, res) => {
  const s = await find(req);
  mine(req, s);
  const { state } = parse(z.object({ state: z.enum(['RUNNING', 'PAUSED', 'DONE']) }), req.body);
  if (state !== s.state) {
    await prisma.exploreSession.update({ where: { id: s.id }, data: { state, elapsedSec: elapsed(s), runningSince: state === 'RUNNING' ? new Date() : null, endedAt: state === 'DONE' ? new Date() : null } });
    if (state === 'DONE') await logActivity(prisma, req, `Finished exploratory session ${s.code}: ${s.notes.length} notes, ${s.notes.filter((n) => n.bug).length} bugs`);
  }
  ok(res, show(await find(req)), 'Session updated');
});

router.delete('/:id', async (req, res) => {
  ownerOrAdmin(req);
  const s = await find(req);
  await prisma.exploreSession.delete({ where: { id: s.id } });
  await logActivity(prisma, req, `Deleted exploratory session ${s.code}`);
  ok(res, null, 'Session deleted. Its bugs and test cases are kept');
});

router.post('/:id/notes', async (req, res) => {
  const s = await find(req);
  mustBeOpen(s);
  if (s.notes.length >= 500) throw new HttpError(409, 'A session can have at most 500 notes');
  ok(res, await prisma.sessionNote.create({ data: { ...parse(noteSchema, req.body), sessionId: s.id, atSec: elapsed(s), userId: req.user.id } }), 'Note added', 201);
});
router.patch('/:id/notes/:noteId', async (req, res) => {
  const n = findNote(await find(req), req.params.noteId);
  if (n.userId !== req.user.id && !isOwnerOrAdmin(req)) throw new HttpError(403, 'Only its writer or a project lead can change a note');
  ok(res, await prisma.sessionNote.update({ where: { id: n.id }, data: parse(noteSchema.partial(), req.body) }), 'Note saved');
});
router.delete('/:id/notes/:noteId', async (req, res) => {
  const n = findNote(await find(req), req.params.noteId);
  if (n.userId !== req.user.id && !isOwnerOrAdmin(req)) throw new HttpError(403, 'Only its writer or a project lead can delete a note');
  await prisma.sessionNote.delete({ where: { id: n.id } });
  ok(res, null, 'Note deleted');
});

router.post('/:id/notes/:noteId/files', rawFile, async (req, res) => {
  const s = await find(req);
  mustBeOpen(s);
  const n = findNote(s, req.params.noteId);
  const data = readFile(req, n.files.length, 'A note');
  ok(res, await prisma.sessionFile.create({ data: { ...data, noteId: n.id }, select: file }), 'File attached', 201);
});
router.get('/:id/notes/:noteId/files/:fileId', async (req, res) => {
  const n = findNote(await find(req), req.params.noteId);
  sendFile(req, res, await prisma.sessionFile.findFirst({ where: { id: req.params.fileId, noteId: n.id } }));
});

/** Reports a bug from a note. Its screenshots come along. */
router.post('/:id/notes/:noteId/bug', async (req, res) => {
  const s = await find(req);
  const n = findNote(s, req.params.noteId);
  if (n.bug) throw new HttpError(409, `This note is already ${n.bug.code}`);
  const bug = await createBug(req, { environment: s.environment, module: s.area, ...req.body });
  const files = await prisma.sessionFile.findMany({ where: { noteId: n.id }, take: MAX_FILES });
  await prisma.$transaction([
    prisma.sessionNote.update({ where: { id: n.id }, data: { bugId: bug.id } }),
    ...files.map(({ fileName, mimeType, size, data }) => prisma.bugAttachment.create({ data: { fileName, mimeType, size, data, bugId: bug.id, uploadedById: req.user.id } })),
  ]);
  ok(res, bug, `${bug.code} reported`, 201);
});

router.post('/:id/notes/:noteId/test-case', async (req, res) => {
  const s = await find(req);
  const n = findNote(s, req.params.noteId);
  if (n.testCase) throw new HttpError(409, `This note is already ${n.testCase.code}`);
  const data = parse(z.object({ title: text(200).min(3), expectedResult: text(5000).min(1), steps: z.array(text(1000).min(1)).max(50).default([]) }), req.body);
  const [tc] = await createCases(req, [{ ...data, module: s.area, description: `From exploratory session ${s.code}: ${n.text}`.slice(0, 5000) }]);
  await prisma.sessionNote.update({ where: { id: n.id }, data: { testCaseId: tc.id } });
  ok(res, tc, `${tc.code} created`, 201);
});

export default router;
