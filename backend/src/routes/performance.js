import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { k6Script } from '../performance/k6.js';
import { authorizeTarget, enqueuePerf, limits, liveTimeline, performanceStatus } from '../performance/runner.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const configSchema = z.object({
  name: z.string().trim().min(2).max(100),
  url: z.string().trim().max(2000),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']).default('GET'),
  headers: z.array(z.object({ key: z.string().max(200), value: z.string().max(2000) })).max(20).default([]),
  body: z.string().max(50_000).default(''),
  stages: z.array(z.object({ durationSec: z.number().int().min(1).max(600), target: z.number().int().min(0).max(1000) })).min(1).max(10),
  thinkTimeMs: z.number().int().min(0).max(10_000).default(0),
  timeoutMs: z.number().int().min(100).max(60_000).default(10_000),
  thresholds: z.object({ p95Ms: z.number().positive().optional(), errorRatePct: z.number().min(0).max(100).optional(), minRps: z.number().positive().optional() }).default({}),
  engine: z.enum(['auto', 'builtin', 'k6']).default('auto'),
});
const validate = (body) => {
  const cfg = parse(configSchema, body);
  const { maxVus, maxDurationSec } = limits();
  const duration = cfg.stages.reduce((s, st) => s + st.durationSec, 0);
  if (duration > maxDurationSec) throw new HttpError(400, `Total duration is ${duration}s; the limit on this server is ${maxDurationSec}s`);
  if (cfg.stages.some((s) => s.target > maxVus)) throw new HttpError(400, `At most ${maxVus} virtual users on this server`);
  if (!cfg.stages.some((s) => s.target > 0)) throw new HttpError(400, 'At least one stage needs virtual users');
  authorizeTarget(cfg.url);
  return cfg;
};

router.get('/status', (_req, res) => ok(res, performanceStatus()));

router.get('/tests', async (req, res) => ok(res, await prisma.performanceTest.findMany({ where: { projectId: req.project.id }, orderBy: { name: 'asc' } })));

router.post('/tests', async (req, res) => {
  const config = validate(req.body);
  const existing = await prisma.performanceTest.findFirst({ where: { projectId: req.project.id, name: config.name } });
  const test = existing
    ? await prisma.performanceTest.update({ where: { id: existing.id }, data: { config } })
    : await prisma.performanceTest.create({ data: { projectId: req.project.id, name: config.name, config } });
  ok(res, test, 'Test saved', existing ? 200 : 201);
});

router.delete('/tests/:id', async (req, res) => {
  const { count } = await prisma.performanceTest.deleteMany({ where: { id: req.params.id, projectId: req.project.id } });
  if (!count) throw new HttpError(404, 'Test not found');
  ok(res, null, 'Test deleted');
});

router.post('/run', async (req, res) => {
  const config = validate(req.body);
  if (performanceStatus().queued >= 5) throw new HttpError(429, 'The performance queue is full. Try again shortly.');
  const run = await prisma.performanceRun.create({ data: { projectId: req.project.id, name: config.name, config, triggeredById: req.user.id } });
  await logActivity(prisma, req, `Started performance test "${config.name}"`);
  enqueuePerf(run.id);
  ok(res, run, 'Performance test queued', 201);
});

router.post('/k6-script', (req, res) => {
  const config = parse(configSchema, req.body);
  res.type('application/javascript').attachment(`${config.name.replace(/[^\w-]+/g, '-').toLowerCase()}.k6.js`).send(k6Script(config));
});

router.get('/runs', async (req, res) => ok(res, await prisma.performanceRun.findMany({
  where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, take: 30,
  select: { id: true, name: true, state: true, engine: true, summary: true, createdAt: true, triggeredBy: { select: { name: true } } },
})));

router.get('/runs/:id', async (req, res) => {
  const run = await prisma.performanceRun.findFirst({ where: { id: req.params.id, projectId: req.project.id }, include: { triggeredBy: { select: { name: true } } } });
  if (!run) throw new HttpError(404, 'Run not found');
  ok(res, { ...run, timeline: liveTimeline(run.id) ?? run.timeline });
});

export default router;
