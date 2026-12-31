import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { complete } from '../ai/providers.js';
import { checkScript } from '../automation/guard.js';
import { DEMO_MAP, EXAMPLES } from '../automation/examples.js';
import { automationStatus, enqueue, liveLogs } from '../automation/worker.js';
import { openRun } from '../utils/automated.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const scriptSchema = z.object({ name: z.string().trim().min(2).max(100), code: z.string().min(10).max(50_000) });
export const canRun = (user) => ['ADMIN', 'AUTOMATION_ENGINEER'].includes(user.role);

router.get('/status', (req, res) => ok(res, { ...automationStatus(), canRun: canRun(req.user) }));

router.get('/scripts', async (req, res) => ok(res, await prisma.automationScript.findMany({
  where: { projectId: req.project.id }, orderBy: { name: 'asc' },
  include: { runs: { orderBy: { createdAt: 'desc' }, take: 1, select: { state: true, passed: true, failed: true, createdAt: true } } },
})));

const findScript = async (req) => {
  const script = await prisma.automationScript.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!script) throw new HttpError(404, 'Script not found');
  return script;
};
const uniqueName = async (req, name, exceptId) => {
  if (await prisma.automationScript.findFirst({ where: { projectId: req.project.id, name, ...(exceptId && { id: { not: exceptId } }) } })) throw new HttpError(409, 'A script with this name already exists');
};

router.post('/scripts', async (req, res) => {
  const data = parse(scriptSchema, req.body);
  await uniqueName(req, data.name);
  const script = await prisma.automationScript.create({ data: { ...data, projectId: req.project.id } });
  ok(res, { ...script, problems: checkScript(script.code) }, 'Script saved', 201);
});

router.post('/scripts/examples', async (req, res) => {
  const existing = new Set((await prisma.automationScript.findMany({ where: { projectId: req.project.id }, select: { name: true } })).map((s) => s.name));
  const toAdd = EXAMPLES.filter(([name]) => !existing.has(name));
  await prisma.automationScript.createMany({ data: toAdd.map(([name, code]) => ({ name, code, projectId: req.project.id })) });
  ok(res, { added: toAdd.length }, `Added ${toAdd.length} example scripts`, 201);
});

router.get('/scripts/:id', async (req, res) => { const s = await findScript(req); ok(res, { ...s, problems: checkScript(s.code) }); });

router.put('/scripts/:id', async (req, res) => {
  const script = await findScript(req);
  const data = parse(scriptSchema, req.body);
  await uniqueName(req, data.name, script.id);
  const updated = await prisma.automationScript.update({ where: { id: script.id }, data });
  ok(res, { ...updated, problems: checkScript(updated.code) }, 'Script saved');
});

router.delete('/scripts/:id', async (req, res) => {
  const script = await findScript(req);
  await prisma.automationScript.delete({ where: { id: script.id } });
  ok(res, null, 'Script deleted');
});

/** Also used by schedules. */
export async function startScript(req, scriptId, { testRunId, scheduleId } = {}) {
  const status = automationStatus();
  if (!status.enabled) throw new HttpError(403, 'Running scripts is switched off on this website.');
  if (!canRun(req.user)) throw new HttpError(403, 'Only Admins and Automation Engineers can run scripts');
  if (status.queued >= 10) throw new HttpError(429, 'The run queue is full. Try again in a minute.');
  const script = await prisma.automationScript.findFirst({ where: { id: scriptId, projectId: req.project.id } });
  if (!script) throw new HttpError(404, 'Script not found');
  const testRun = await openRun(req.project.id, testRunId);
  const problems = checkScript(script.code);
  if (problems.length) throw new HttpError(400, `The script can't run: ${problems.join('; ')}`, problems);
  const run = await prisma.automationRun.create({ data: { projectId: req.project.id, scriptId: script.id, scriptName: script.name, code: script.code, triggeredById: req.user.id, testRunId: testRun?.id, scheduleId } });
  await logActivity(prisma, req, `Started automation run "${script.name}"`);
  enqueue(run.id);
  return run;
}
router.post('/scripts/:id/run', async (req, res) => ok(res, await startScript(req, req.params.id, { testRunId: req.body?.testRunId }), 'Run queued', 201));

router.get('/runs', async (req, res) => ok(res, await prisma.automationRun.findMany({
  where: { projectId: req.project.id, ...(req.query.scriptId && { scriptId: String(req.query.scriptId) }) }, orderBy: { createdAt: 'desc' }, take: 30,
  select: { id: true, scriptId: true, scriptName: true, state: true, passed: true, failed: true, durationMs: true, createdAt: true, triggeredBy: { select: { name: true } } },
})));

router.get('/runs/:id', async (req, res) => {
  const run = await prisma.automationRun.findFirst({
    where: { id: req.params.id, projectId: req.project.id },
    include: { artifacts: { select: { id: true, kind: true, name: true, mimeType: true, size: true } }, triggeredBy: { select: { name: true } } },
  });
  if (!run) throw new HttpError(404, 'Run not found');
  ok(res, { ...run, logs: liveLogs(run.id) ?? run.logs });
});

router.get('/runs/:id/artifacts/:artifactId', async (req, res) => {
  const file = await prisma.automationArtifact.findFirst({ where: { id: req.params.artifactId, runId: req.params.id, run: { projectId: req.project.id } } });
  if (!file) throw new HttpError(404, 'File not found');
  const inline = file.mimeType === 'image/png' && req.query.download !== '1';
  res.set({ 'Content-Type': file.mimeType, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${file.name.replace(/[^\w.\- ()›]/g, '_')}"`, 'Cache-Control': 'private, max-age=300' });
  res.send(Buffer.from(file.data));
});

// The AI writes a Playwright script for the Demo Shop (or a described page); the tester reviews it before running.
router.post('/generate', async (req, res) => {
  const { description } = parse(z.object({ description: z.string().trim().min(5).max(4000) }), req.body);
  const system = `You write Playwright tests in JavaScript (ES modules) for Plimsure's Automation Lab.
Rules: start with "import { test, expect } from '@playwright/test';" and import nothing else. No require, process, fs, eval or dynamic import.
Use role/label/test-id locators (getByRole, getByLabel, getByTestId), web-first assertions (await expect(...).toBeVisible()), relative URLs.
One behaviour per test, clear test titles, short comments. Reply with only the code, no explanation.

${DEMO_MAP}`;
  const result = await complete({ system, messages: [{ role: 'user', content: description }] });
  const code = result.text.trim().replace(/^```(?:javascript|js)?\s*/i, '').replace(/```\s*$/, '').trim();
  ok(res, { code, problems: checkScript(code), provider: result.provider, model: result.model });
});

export default router;
