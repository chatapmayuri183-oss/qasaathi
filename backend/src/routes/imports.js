// Test results from outside: a JUnit report uploaded by a person, or sent by a CI job with a project token.
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { isOwnerOrAdmin, logActivity, ownerOrAdmin, projectRole } from '../middleware/auth.js';
import { matchTests, openRun, readJUnit, recordAutomated } from '../utils/automated.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const rawXml = express.raw({ type: () => true, limit: 10 * 1024 * 1024 });
const flag = z.enum(['1', 'true', '0', 'false', '']).optional().transform((v) => v === '1' || v === 'true');
const options = z.object({
  name: z.string().trim().max(150).optional(), build: z.string().trim().max(100).default(''), environment: z.string().trim().max(100).default(''),
  release: z.string().trim().max(60).optional(), run: z.string().trim().max(60).optional(), create: flag, preview: flag,
});
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const xmlOf = (req) => { if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Send the JUnit XML report as the body of the request'); return req.body.toString('utf8'); };

async function importReport(req, res, source) {
  const o = parse(options, req.query);
  const tests = readJUnit(xmlOf(req));
  if (o.preview) {
    return ok(res, (await matchTests(req.project, tests)).map((t) => ({ key: t.key, name: t.name, group: t.group, status: t.status, testCase: t.testCase && { id: t.testCase.id, code: t.testCase.code, title: t.testCase.title } })));
  }
  const release = o.release ? await prisma.release.findFirst({ where: { projectId: req.project.id, OR: [{ id: o.release }, { name: o.release }] } }) : null;
  if (o.release && !release) throw new HttpError(404, `There is no release "${o.release}" in ${req.project.key}`);
  const run = await openRun(req.project.id, o.run);
  const done = await recordAutomated({
    project: req.project, userId: req.user.id, tests, source, run, build: o.build, environment: o.environment, createMissing: o.create,
    newRun: { name: o.name || `Automated tests${o.build ? `, build ${o.build}` : ''}`, releaseId: release?.id ?? null },
  });
  const count = (s) => done.results.filter((r) => r.status === s).length;
  const link = done.run ? `${config.clientOrigin}/test-runs/${done.run.code}` : null;
  ok(res, { ...done, unmatched: done.unmatched.slice(0, 200), unmatchedCount: done.unmatched.length, passed: count('PASSED'), failed: count('FAILED'), skipped: count('SKIPPED'), link },
    done.results.length ? `${done.results.length} test cases updated` : 'No test in this report belongs to a test case yet', 201);
}

router.post('/junit', rawXml, (req, res) => importReport(req, res, 'CI'));

/** Remembers which test case each automated test belongs to. */
router.put('/links', async (req, res) => {
  const { links } = parse(z.object({ links: z.array(z.object({ name: z.string().min(1).max(800), testCaseId: z.string() })).min(1).max(1000) }), req.body);
  const ids = [...new Set(links.map((l) => l.testCaseId))];
  if (await prisma.testCase.count({ where: { id: { in: ids }, projectId: req.project.id } }) !== ids.length) throw new HttpError(400, 'Test case does not belong to this project');
  await prisma.$transaction(links.map((l) => prisma.testLink.upsert({ where: { projectId_name: { projectId: req.project.id, name: l.name } }, update: { testCaseId: l.testCaseId }, create: { ...l, projectId: req.project.id } })));
  ok(res, { saved: links.length }, 'Links saved');
});

// ---- tokens for CI jobs ----
router.get('/tokens', async (req, res) => ok(res, isOwnerOrAdmin(req) ? await prisma.ciToken.findMany({
  where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, lastUsedAt: true, createdAt: true },
}) : []));

router.post('/tokens', async (req, res) => {
  ownerOrAdmin(req);
  const { name } = parse(z.object({ name: z.string().trim().min(2).max(60) }), req.body);
  if (await prisma.ciToken.count({ where: { projectId: req.project.id } }) >= 20) throw new HttpError(409, 'A project can have at most 20 tokens. Delete one first');
  const token = `plim_${crypto.randomBytes(24).toString('hex')}`;
  const saved = await prisma.ciToken.create({ data: { projectId: req.project.id, name, tokenHash: hash(token), createdById: req.user.id } });
  await logActivity(prisma, req, `Added the CI token "${name}"`);
  ok(res, { id: saved.id, name, token }, 'Copy the token now. It is not shown again', 201);
});

router.delete('/tokens/:id', async (req, res) => {
  ownerOrAdmin(req);
  const { count } = await prisma.ciToken.deleteMany({ where: { id: req.params.id, projectId: req.project.id } });
  if (!count) throw new HttpError(404, 'Token not found');
  await logActivity(prisma, req, 'Deleted a CI token');
  ok(res, null, 'Token deleted. Jobs that use it can no longer send results');
});

export default router;

/** Used by CI jobs, with a token instead of a login. The token can only send results to its own project. */
export const ci = Router();
const limiter = rateLimit({ windowMs: 60_000, limit: 30, skip: () => config.isTest, message: { success: false, message: 'Too many requests, wait a minute' } });
ci.post('/junit', limiter, async (req, _res, next) => {
  const token = /^Bearer (plim_[a-f0-9]{48})$/.exec(req.get('authorization') || '')?.[1];
  const found = token && await prisma.ciToken.findUnique({ where: { tokenHash: hash(token) }, include: { project: true, createdBy: true } });
  if (!found) throw new HttpError(401, 'The token is missing or not valid');
  const member = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: found.projectId, userId: found.createdById } } });
  // A token never outlives the rights of the person who made it.
  if (!['LEAD', 'TESTER'].includes(projectRole(found.createdBy, found.project, member))) throw new HttpError(403, 'The person who made this token can no longer add results to the project');
  if (found.project.status === 'ARCHIVED') throw new HttpError(409, 'Project is archived and read-only');
  req.project = found.project;
  req.user = found.createdBy;
  await prisma.ciToken.update({ where: { id: found.id }, data: { lastUsedAt: new Date() } });
  next();
}, rawXml, (req, res) => importReport(req, res, 'CI'));
