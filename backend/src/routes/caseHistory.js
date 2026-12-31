// Versions and reviews of a test case. Mounted inside the test case routes.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { isOwnerOrAdmin, logActivity } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { CONTENT, changeCase, expandSteps } from '../utils/caseContent.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const find = async (req) => {
  const tc = await prisma.testCase.findFirst({ where: { projectId: req.project.id, OR: [{ id: req.params.id }, { code: req.params.id }] } });
  if (!tc) throw new HttpError(404, 'Test case not found');
  return tc;
};

router.get('/:id/versions', async (req, res) => {
  const tc = await find(req);
  const versions = await prisma.caseVersion.findMany({ where: { testCaseId: tc.id }, orderBy: { version: 'desc' }, include: { user: { select: { name: true } } } });
  if (!versions.some((v) => v.version === tc.version)) {
    // Never changed since versions exist: what it says now is the only version there is.
    const [full] = await expandSteps(req.project.id, [tc]);
    const author = await prisma.user.findUnique({ where: { id: tc.createdById }, select: { name: true } });
    versions.unshift({ id: 'current', version: tc.version, createdAt: tc.updatedAt, note: '', user: author, data: { title: tc.title, ...Object.fromEntries(CONTENT.map((k) => [k, tc[k]])), shown: { steps: full.steps, stepExpected: full.stepExpected } } });
  }
  ok(res, versions);
});

/** Goes back to an earlier text. That is a new version too, so nothing is lost. */
router.post('/:id/versions/:version/restore', async (req, res) => {
  const tc = await find(req);
  const old = await prisma.caseVersion.findUnique({ where: { testCaseId_version: { testCaseId: tc.id, version: Number(req.params.version) || 0 } } });
  if (!old) throw new HttpError(404, 'Version not found');
  const data = { title: old.data.title, ...Object.fromEntries(CONTENT.map((k) => [k, old.data[k]])) };
  const updated = await prisma.$transaction((tx) => changeCase(tx, req.project, tc, data, req.user.id, `Went back to version ${old.version}`));
  await logActivity(prisma, req, `${tc.code}: went back to version ${old.version}`);
  ok(res, updated, `${tc.code} is back to version ${old.version}`);
});

const reviewSchema = z.object({ action: z.enum(['REQUEST', 'APPROVE', 'CHANGES']), reviewerId: z.string().optional(), note: z.string().trim().max(2000).default('') });

/** One step in a review. Returns why it is not possible, or null when it was done. */
async function reviewStep(req, tc, { action, reviewerId, note }) {
  if (action === 'REQUEST') {
    if (tc.reviewState === 'APPROVED') return 'is already approved';
    await prisma.$transaction([
      prisma.testCase.update({ where: { id: tc.id }, data: { reviewState: 'IN_REVIEW', reviewerId } }),
      prisma.caseReview.create({ data: { testCaseId: tc.id, version: tc.version, action: 'REQUESTED', note, userId: req.user.id } }),
    ]);
    return null;
  }
  if (tc.reviewState !== 'IN_REVIEW') return 'is not waiting for a review';
  if (tc.reviewerId !== req.user.id && !isOwnerOrAdmin(req)) return 'is waiting for someone else’s review';
  const asked = await prisma.caseReview.findFirst({ where: { testCaseId: tc.id, action: 'REQUESTED' }, orderBy: { createdAt: 'desc' } });
  if (asked?.userId === req.user.id) return 'was sent for review by you, so another person has to review it';
  await prisma.$transaction([
    prisma.testCase.update({ where: { id: tc.id }, data: { reviewState: action === 'APPROVE' ? 'APPROVED' : 'CHANGES' } }),
    prisma.caseReview.create({ data: { testCaseId: tc.id, version: tc.version, action: action === 'APPROVE' ? 'APPROVED' : 'CHANGES', note, userId: req.user.id } }),
  ]);
  await notify({ userId: asked?.userId, actorId: req.user.id, type: 'reviewDone', message: `${req.user.name} ${action === 'APPROVE' ? 'approved' : 'asked for changes to'} ${tc.code} "${tc.title}"${note ? `: ${note.slice(0, 200)}` : ''}`, link: `/test-cases/${tc.code}` });
  return null;
}

async function review(req, cases, data) {
  if (!req.project.reviewCases) throw new HttpError(409, 'Reviews are not switched on in this project. A project lead can do that in Projects, Manage');
  if (data.action === 'CHANGES' && !data.note) throw new HttpError(400, 'Write what has to change');
  if (data.action === 'REQUEST') {
    if (!data.reviewerId) throw new HttpError(400, 'Choose who reviews it');
    if (data.reviewerId === req.user.id) throw new HttpError(400, 'Choose another person: nobody reviews their own request');
    const member = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: req.project.id, userId: data.reviewerId } } });
    if (!member || !['LEAD', 'TESTER'].includes(member.role)) throw new HttpError(400, 'The reviewer must be a lead or a tester of this project');
  }
  const skipped = [];
  for (const tc of cases) { const why = await reviewStep(req, tc, data); if (why) skipped.push(`${tc.code} ${why}`); }
  const done = cases.length - skipped.length;
  if (done && data.action === 'REQUEST') await notify({ userId: data.reviewerId, actorId: req.user.id, type: 'reviewAsked', message: `${req.user.name} asked you to review ${done === 1 && cases.length === 1 ? `${cases[0].code} "${cases[0].title}"` : `${done} test cases in ${req.project.key}`}`, link: cases.length === 1 ? `/test-cases/${cases[0].code}` : '/' });
  if (done) await logActivity(prisma, req, `${{ REQUEST: 'Asked for a review of', APPROVE: 'Approved', CHANGES: 'Asked for changes to' }[data.action]} ${cases.length === 1 ? cases[0].code : `${done} test cases`}`);
  return { done, skipped };
}

router.post('/bulk-review', async (req, res) => {
  const { ids, ...data } = parse(reviewSchema.extend({ ids: z.array(z.string()).min(1).max(500) }), req.body);
  ok(res, await review(req, await prisma.testCase.findMany({ where: { id: { in: ids }, projectId: req.project.id, archivedAt: null } }), data), 'Reviews updated');
});

router.post('/:id/review', async (req, res) => {
  const tc = await find(req);
  const { skipped } = await review(req, [tc], parse(reviewSchema, req.body));
  if (skipped.length) throw new HttpError(409, skipped[0]);
  ok(res, null, 'Review updated');
});

export default router;
