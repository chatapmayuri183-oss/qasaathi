// Queues performance runs and executes them with k6 (if installed) or the built-in engine, each in its own process.
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../db.js';
import { notify } from '../notify.js';
import { demoBaseUrl } from '../automation/worker.js';
import { HttpError } from '../utils/http.js';
import { evaluate } from './stats.js';
import { k6Binary, k6Script, parseK6 } from './k6.js';

const RUNS_DIR = fileURLToPath(new URL('../../.runs/', import.meta.url));
const ENGINE = fileURLToPath(new URL('./engine.js', import.meta.url));
const live = new Map();
const queue = [];
let busy = false;

export const limits = () => ({ maxVus: Number(process.env.PERF_MAX_VUS || 50), maxDurationSec: Number(process.env.PERF_MAX_DURATION_SEC || 120) });
export const allowedTargets = () => [new URL(demoBaseUrl()).host, ...(process.env.PERF_ALLOWED_TARGETS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)];

/** Load may only be sent to the TestPilot server itself (Demo Shop) or to hosts the administrator approved. */
export function authorizeTarget(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new HttpError(400, 'Enter a full URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, 'Only http and https URLs are allowed');
  const host = `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? '443' : '80')}`.toLowerCase();
  const allowed = allowedTargets().map((h) => (h.includes(':') ? h : `${h}:80`));
  if (!allowed.includes(host) && !allowedTargets().includes(parsed.host.toLowerCase())) {
    throw new HttpError(403, `Load tests can only target the Demo Shop or hosts listed in PERF_ALLOWED_TARGETS (${parsed.host} is not). Only load-test systems you own.`);
  }
}

export function performanceStatus() {
  return { k6: k6Binary() ? 'installed' : 'not installed', ...limits(), allowedTargets: allowedTargets(), demoUrl: demoBaseUrl(), queued: queue.length, running: busy };
}
export const liveTimeline = (id) => live.get(id);

export function enqueuePerf(runId) { queue.push(runId); pump(); }

async function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const id = queue.shift();
  try { await execute(id); } catch (error) {
    await prisma.performanceRun.update({ where: { id }, data: { state: 'ERROR', error: String(error.message).slice(0, 1000), finishedAt: new Date() } }).catch(() => {});
  } finally { live.delete(id); busy = false; pump(); }
}

const cleanEnv = () => Object.fromEntries(['PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'LOCALAPPDATA', 'APPDATA'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));

async function execute(id) {
  const run = await prisma.performanceRun.findUnique({ where: { id } });
  const cfg = run.config;
  const totalSec = cfg.stages.reduce((s, st) => s + st.durationSec, 0);
  const engine = cfg.engine === 'builtin' || !k6Binary() ? 'builtin' : 'k6';
  const dir = join(RUNS_DIR, `perf-${id}`);
  await mkdir(dir, { recursive: true });
  await prisma.performanceRun.update({ where: { id }, data: { state: 'RUNNING', engine, startedAt: new Date() } });
  live.set(id, []);
  try {
    let child;
    if (engine === 'k6') {
      await writeFile(join(dir, 'script.js'), k6Script(cfg));
      child = spawn(k6Binary(), ['run', '--quiet', '--no-color', '--summary-export', 'summary.json', '--out', 'json=points.json', 'script.js'], { cwd: dir, env: cleanEnv(), windowsHide: true });
    } else {
      await writeFile(join(dir, 'config.json'), JSON.stringify(cfg));
      child = spawn(process.execPath, [ENGINE, join(dir, 'config.json')], { cwd: dir, env: cleanEnv(), windowsHide: true });
    }
    let final = null;
    let stderr = '';
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const msg = JSON.parse(line);
        if (msg.type === 'tick') live.get(id)?.push(msg);
        if (msg.type === 'done') final = msg;
      } catch { /* k6 prints plain text */ }
    });
    child.stderr.on('data', (c) => { stderr = (stderr + c).slice(-20_000); });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, (totalSec + 45) * 1000);
    const code = await new Promise((resolve) => child.on('close', resolve));
    clearTimeout(timer);
    if (timedOut) throw new Error('The test did not finish in time and was stopped');

    let result = final;
    if (engine === 'k6') {
      // k6 exits with 99 when thresholds fail; the results are still valid.
      if (code !== 0 && code !== 99) throw new Error(`k6 failed (exit ${code}): ${stderr.slice(-500)}`);
      result = await parseK6(await readFile(join(dir, 'summary.json'), 'utf8'), join(dir, 'points.json'), totalSec);
    } else if (!final) {
      throw new Error(`The load engine stopped unexpectedly: ${stderr.slice(-500)}`);
    }
    const verdict = evaluate(result.summary, cfg.thresholds);
    await prisma.performanceRun.update({ where: { id }, data: {
      state: verdict.passed ? 'PASSED' : 'FAILED', summary: result.summary, timeline: result.timeline, checks: verdict.checks, finishedAt: new Date(),
    } });
    await notify({ userId: run.triggeredById, type: 'runFinished', message: `Performance test "${run.name}" ${verdict.passed ? 'passed' : 'failed'}: p95 ${result.summary.p95Ms} ms, ${result.summary.errorRatePct}% errors`, link: '/performance' });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function recoverStalePerfRuns() {
  await prisma.performanceRun.updateMany({ where: { state: { in: ['QUEUED', 'RUNNING'] } }, data: { state: 'ERROR', error: 'The server restarted before this run finished', finishedAt: new Date() } });
}
