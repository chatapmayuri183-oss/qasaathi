// Schedules of a project: run an API collection or a script, or start a test run, on chosen days.
import { Router } from 'express';
import { z } from 'zod';
import { automationStatus } from '../automation/worker.js';
import { prisma } from '../db.js';
import { isOwnerOrAdmin, logActivity } from '../middleware/auth.js';
import { nextRun, runSchedule, validZone } from '../scheduler.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { canRun } from './automation.js';
import { checkMember, selection } from './runs.js';

const router = Router({ mergeParams: true });
const optional = z.preprocess((v) => v || undefined, z.string().max(60).optional());
const schema = z.object({
  name: z.string().trim().min(3).max(100),
  kind: z.enum(['COLLECTION', 'SCRIPT', 'TEST_RUN']),
  target: z.object({ collection: optional, environmentId: optional, scriptId: optional, assigneeId: optional, releaseId: optional, select: selection.optional() }),
  days: z.array(z.number().int().min(0).max(6)).min(1, 'choose at least one day').max(7).transform((d) => [...new Set(d)].sort()),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use a time such as 09:30'),
  timezone: z.string().max(60).refine(validZone, 'unknown time zone'),
  enabled: z.boolean().default(true),
});

/** Everything a schedule points to must be in this project. */
async function check(req, { kind, target }) {
  const projectId = req.project.id;
  if (kind === 'COLLECTION') {
    if (!target.collection || !(await prisma.apiRequest.count({ where: { projectId, collection: target.collection } }))) throw new HttpError(400, 'Choose a collection with saved requests');
    if (target.environmentId && !(await prisma.apiEnvironment.findFirst({ where: { id: target.environmentId, projectId } }))) throw new HttpError(400, 'Environment not found');
    return { collection: target.collection, environmentId: target.environmentId };
  }
  if (kind === 'SCRIPT') {
    if (!automationStatus().enabled) throw new HttpError(403, 'Running scripts is switched off on this website');
    if (!canRun(req.user)) throw new HttpError(403, 'Only Admins and Automation Engineers can run scripts');
    if (!target.scriptId || !(await prisma.automationScript.findFirst({ where: { id: target.scriptId, projectId } }))) throw new HttpError(400, 'Choose a script');
    return { scriptId: target.scriptId };
  }
  await checkMember(req, target.assigneeId);
  if (target.releaseId && !(await prisma.release.findFirst({ where: { id: target.releaseId, projectId } }))) throw new HttpError(400, 'Release does not belong to this project');
  return { assigneeId: target.assigneeId, releaseId: target.releaseId, select: target.select || { mode: 'all' } };
}
const find = async (req) => {
  const s = await prisma.schedule.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!s) throw new HttpError(404, 'Schedule not found');
  if (s.createdById !== req.user.id && !isOwnerOrAdmin(req)) throw new HttpError(403, 'Only the person who made this schedule or a project lead can change it');
  return s;
};

router.get('/', async (req, res) => ok(res, await prisma.schedule.findMany({ where: { projectId: req.project.id }, orderBy: { createdAt: 'asc' }, include: { createdBy: { select: { id: true, name: true } } } })));

router.post('/', async (req, res) => {
  const data = parse(schema, req.body);
  data.target = await check(req, data);
  if (await prisma.schedule.count({ where: { projectId: req.project.id } }) >= 20) throw new HttpError(409, 'A project can have at most 20 schedules');
  const s = await prisma.schedule.create({ data: { ...data, projectId: req.project.id, createdById: req.user.id, nextRunAt: nextRun(data) } });
  await logActivity(prisma, req, `Added the schedule "${s.name}"`);
  ok(res, s, 'Schedule saved', 201);
});

router.patch('/:id', async (req, res) => {
  const old = await find(req);
  const data = { ...old, ...parse(schema.extend({ enabled: z.boolean() }).partial(), req.body) };
  // It runs with the rights of its creator, so another person can only pause it or change its time.
  if (req.body.target || (req.body.kind && req.body.kind !== old.kind)) {
    if (old.createdById !== req.user.id) throw new HttpError(403, 'Only the person who made this schedule can change what it runs');
    data.target = await check(req, data);
  }
  const { name, kind, target, days, time, timezone, enabled } = data;
  ok(res, await prisma.schedule.update({ where: { id: old.id }, data: { name, kind, target, days, time, timezone, enabled, nextRunAt: nextRun(data) } }), 'Schedule saved');
});

router.post('/:id/run', async (req, res) => {
  const s = await find(req);
  await prisma.schedule.update({ where: { id: s.id }, data: { lastRunAt: new Date() } });
  await runSchedule(s);
  ok(res, await prisma.schedule.findUnique({ where: { id: s.id } }), 'Started');
});

router.delete('/:id', async (req, res) => {
  const s = await find(req);
  await prisma.schedule.delete({ where: { id: s.id } });
  await logActivity(prisma, req, `Deleted the schedule "${s.name}"`);
  ok(res, null, 'Schedule deleted');
});

export default router;
