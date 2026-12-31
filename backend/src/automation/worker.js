// Runs Playwright scripts one at a time in a separate Node.js process.
// Isolation measures: own process, hard time limit, environment without any Plimsure secrets,
// browsing limited to approved hosts, and a static check of the script (guard.js).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { notify } from '../notify.js';

import { finishSchedule } from '../utils/scheduleResult.js';
import { recordAutomated } from '../utils/automated.js';

const require = createRequire(import.meta.url);
const RUNS_DIR = fileURLToPath(new URL('../../.runs/', import.meta.url));
const TIME_LIMIT_MS = 120_000;
const MAX_LOG = 200_000;
const live = new Map(); // runId -> logs while running
const queue = [];
let busy = false;

export const demoBaseUrl = () => process.env.DEMO_BASE_URL || `http://localhost:${config.port}/demo/`;

export function automationStatus() {
  const enabled = process.env.AUTOMATION_ENABLED ? process.env.AUTOMATION_ENABLED === 'true' : !config.isProd;
  let browserReady = false;
  try {
    const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA || '', 'ms-playwright') : join(process.env.HOME || '', process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright'));
    browserReady = existsSync(browsers) && require('node:fs').readdirSync(browsers).some((d) => d.startsWith('chromium'));
  } catch { browserReady = false; }
  return { enabled, browserReady, demoUrl: demoBaseUrl(), queued: queue.length, running: busy };
}

export const liveLogs = (runId) => live.get(runId);

const allowedHosts = () => {
  const demo = new URL(demoBaseUrl()).host;
  return [demo, ...(process.env.AUTOMATION_ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)];
};

// Every page opened by a script goes through this route filter.
const FIXTURES = `import { test as base, expect } from '@playwright/test';
const allowed = JSON.parse(process.env.TP_ALLOWED_HOSTS || '[]');
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) || allowed.includes(url.host.toLowerCase())) return route.continue();
      console.log('[Plimsure] Blocked request to ' + url.host + ' (not an approved host)');
      return route.abort('blockedbyclient');
    });
    await use(context);
  },
});
export { expect };
`;

const CONFIG = (base) => `export default {
  testDir: '.', testMatch: 'script.spec.mjs', timeout: 30000, globalTimeout: ${TIME_LIMIT_MS - 10_000}, workers: 1, retries: 0, outputDir: 'results',
  reporter: [['list'], ['json', { outputFile: 'report.json' }], ['html', { outputFolder: 'html', open: 'never' }]],
  use: { baseURL: ${JSON.stringify(base)}, headless: true, screenshot: 'on', trace: 'retain-on-failure', video: 'off', actionTimeout: 10000, navigationTimeout: 15000 },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
};
`;

export function enqueue(runId) {
  queue.push(runId);
  pump();
}

async function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const runId = queue.shift();
  try { await execute(runId); } catch (error) {
    await prisma.automationRun.update({ where: { id: runId }, data: { state: 'ERROR', error: String(error.message).slice(0, 1000), finishedAt: new Date() } }).catch(() => {});
  } finally {
    live.delete(runId);
    busy = false;
    pump();
  }
}

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');

function collectTests(report) {
  const out = [];
  const walk = (suite, path) => {
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const result = t.results?.at(-1) || {};
        out.push({
          title: [...path, spec.title].filter(Boolean).join(' › '),
          status: t.status === 'expected' || t.status === 'flaky' ? 'passed' : t.status === 'skipped' ? 'skipped' : 'failed',
          durationMs: result.duration ?? 0,
          error: result.error ? stripAnsi(result.error.message || '').slice(0, 2000) : null,
          location: result.error?.location ? `line ${result.error.location.line}` : null,
          attachments: (result.attachments || []).filter((a) => a.path).map((a) => ({ name: a.name, contentType: a.contentType, path: a.path })),
        });
      }
    }
    for (const child of suite.suites || []) walk(child, child.file ? path : [...path, child.title]);
  };
  for (const s of report.suites || []) walk(s, []);
  return out;
}

async function zipFolder(dir) {
  const zip = new JSZip();
  const add = async (folder, prefix) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const full = join(folder, entry.name);
      if (entry.isDirectory()) await add(full, `${prefix}${entry.name}/`);
      else zip.file(`${prefix}${entry.name}`, await readFile(full));
    }
  };
  await add(dir, '');
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function execute(runId) {
  const run = await prisma.automationRun.findUnique({ where: { id: runId } });
  const dir = join(RUNS_DIR, runId);
  await mkdir(dir, { recursive: true });
  const started = Date.now();
  await prisma.automationRun.update({ where: { id: runId }, data: { state: 'RUNNING', startedAt: new Date() } });
  live.set(runId, '');

  try {
    await writeFile(join(dir, 'fixtures.mjs'), FIXTURES);
    await writeFile(join(dir, 'playwright.config.mjs'), CONFIG(demoBaseUrl()));
    await writeFile(join(dir, 'script.spec.mjs'), run.code.replace(/(['"])@playwright\/test\1/g, "'./fixtures.mjs'"));

    // Only what Node and the browser need. No DATABASE_URL, JWT_SECRET or API keys reach the script.
    const keep = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'LOCALAPPDATA', 'APPDATA', 'PLAYWRIGHT_BROWSERS_PATH', 'ProgramFiles', 'windir', 'LANG'];
    const env = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
    Object.assign(env, { TP_ALLOWED_HOSTS: JSON.stringify(allowedHosts()), CI: '1', FORCE_COLOR: '0', PLAYWRIGHT_HTML_OPEN: 'never' });

    const child = spawn(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '--config', 'playwright.config.mjs'], { cwd: dir, env, windowsHide: true });
    let logs = '';
    const onData = (chunk) => { logs = (logs + stripAnsi(chunk.toString())).slice(-MAX_LOG); live.set(runId, logs); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, TIME_LIMIT_MS);
    const code = await new Promise((resolve) => child.on('close', resolve));
    clearTimeout(timer);

    let tests = [];
    try { tests = collectTests(JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'))); } catch { /* no report: syntax error or timeout */ }

    // Store screenshots, traces of failed tests and the HTML report (size-capped).
    const artifacts = [];
    for (const t of tests) {
      for (const a of t.attachments) {
        try {
          const size = (await stat(a.path)).size;
          const isShot = a.contentType === 'image/png' && size <= 2_000_000;
          const isTrace = a.name === 'trace' && t.status === 'failed' && size <= 10_000_000;
          if ((isShot || isTrace) && artifacts.length < 30) {
            artifacts.push({ kind: isShot ? 'screenshot' : 'trace', name: `${t.title.slice(0, 80)}${isShot ? '.png' : '.zip'}`, mimeType: isShot ? 'image/png' : 'application/zip', data: await readFile(a.path) });
          }
        } catch { /* attachment missing */ }
      }
      delete t.attachments;
    }
    if (existsSync(join(dir, 'html'))) {
      const zip = await zipFolder(join(dir, 'html'));
      if (zip.length <= 20_000_000) artifacts.push({ kind: 'report', name: 'playwright-report.zip', mimeType: 'application/zip', data: zip });
    }

    const passed = tests.filter((t) => t.status === 'passed').length;
    const failed = tests.filter((t) => t.status === 'failed').length;
    const state = timedOut ? 'TIMEOUT' : !tests.length ? 'ERROR' : failed || code !== 0 ? 'FAILED' : 'PASSED';
    await prisma.$transaction([
      prisma.automationRun.update({ where: { id: runId }, data: {
        state, tests, passed, failed, logs, durationMs: Date.now() - started, finishedAt: new Date(),
        error: timedOut ? `Stopped after ${TIME_LIMIT_MS / 1000} seconds` : !tests.length ? 'The script did not run. See the log for the error (often a syntax error).' : null,
      } }),
      ...artifacts.map((a) => prisma.automationArtifact.create({ data: { ...a, runId, size: a.data.length } })),
    ]);
    // Tests with a test case ID in their title (or linked to one) also give that test case a result.
    let updated = 0;
    if (tests.length) {
      try {
        const project = await prisma.project.findUnique({ where: { id: run.projectId } });
        const testRun = run.testRunId && await prisma.testRun.findFirst({ where: { id: run.testRunId, state: 'OPEN' } });
        updated = (await recordAutomated({ project, userId: run.triggeredById, source: 'AUTOMATION', run: testRun || null,
          tests: tests.map((t) => ({ name: t.title, status: t.status.toUpperCase(), message: t.error || '' })) })).results.length;
      } catch (error) { console.error('Automation results were not saved to test cases:', error.message); }
    }
    if (run.scheduleId) await finishSchedule(run.scheduleId, state === 'PASSED', `${passed} passed, ${failed} failed`, '/automation');
    else await notify({ userId: run.triggeredById, type: 'runFinished', message: `Automation run "${run.scriptName}" ${state.toLowerCase()}: ${passed} passed, ${failed} failed${updated ? `. ${updated} test case${updated === 1 ? '' : 's'} updated` : ''}`, link: '/automation' });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Runs left RUNNING or QUEUED by a previous server process can never finish. */
export async function recoverStaleRuns() {
  await prisma.automationRun.updateMany({ where: { state: { in: ['QUEUED', 'RUNNING'] } }, data: { state: 'ERROR', error: 'The server restarted before this run finished', finishedAt: new Date() } });
}
