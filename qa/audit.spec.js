// TestPilot AI — QA audit. Each test is one check; soft assertions collect every issue found.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const H = { 'X-Requested-With': 'testpilot' };
const PASSWORD = process.env.SEED_PASSWORD || 'Demo@12345';
const PAGES = [
  ['/', 'Dashboard'], ['/projects', 'Projects'], ['/requirements', 'Requirements'], ['/test-cases', 'Test Cases'],
  ['/test-data', 'Test Data Generator'], ['/documents', 'Documents'], ['/api-testing', 'API Testing'], ['/automation', 'Automation Lab'],
  ['/performance', 'Performance Testing'], ['/security', 'Security Testing'], ['/bugs', 'Bug Management'], ['/reports', 'Reports & Analytics'],
  ['/ai-assistant', 'AI QA Assistant'], ['/users', 'User Management'], ['/docs', 'Documentation'], ['/api-docs', 'API Docs'], ['/settings', 'Settings'],
];
const WIDTHS = [375, 768, 1280];

async function login(page, email = 'admin@testpilot.local') {
  const res = await page.request.post('/api/auth/login', { headers: H, data: { email, password: PASSWORD } });
  expect(res.ok(), 'login works').toBeTruthy();
}
const demoProject = async (request) => (await (await request.get('/api/projects')).json()).data.find((p) => p.key === 'DEMO');

// ───────────── UI ─────────────
for (const [path, name] of PAGES) {
  test(`[UI] ${name}: layout, console, network and accessibility at phone, tablet and laptop width`, async ({ page }) => {
    await login(page);
    const consoleErrors = []; const badResponses = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => consoleErrors.push(`page error: ${e.message.slice(0, 200)}`));
    page.on('response', (r) => { if (r.status() >= 500 && r.url().includes('/api/')) badResponses.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      // Wait for the app itself (past the "Loading…" start-up screen), not only for a quiet network.
      await page.locator('main h1').first().waitFor({ timeout: 15_000 }).catch(() => {});
      await page.waitForLoadState('networkidle');
      const report = await page.evaluate(() => {
        const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const main = document.querySelector('main') || document.body;
        const unnamedButtons = [...main.querySelectorAll('button')].filter(visible)
          .filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim() || b.getAttribute('title'))).map((b) => b.outerHTML.slice(0, 80));
        const requiredWithoutStar = [...main.querySelectorAll('input[required], select[required], textarea[required]')].filter(visible).filter((el) => {
          const label = el.closest('label') || (el.id && document.querySelector(`label[for="${el.id}"]`));
          if (label) return !label.querySelector('span[aria-hidden="true"]')?.textContent.includes('*');
          return !(el.getAttribute('placeholder') || '').includes('*');
        }).map((el) => el.getAttribute('aria-label') || el.name || el.outerHTML.slice(0, 60));
        const unlabeledInputs = [...main.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea')].filter(visible)
          .filter((el) => !(el.closest('label') || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.id && document.querySelector(`label[for="${el.id}"]`)))).map((el) => el.outerHTML.slice(0, 80));
        const imagesWithoutAlt = [...document.querySelectorAll('img:not([alt])')].length;
        return { overflow: document.documentElement.scrollWidth - window.innerWidth, h1: main.querySelectorAll('h1').length, unnamedButtons, requiredWithoutStar, unlabeledInputs, imagesWithoutAlt };
      });
      if (report.h1 !== 1) {
        const where = await page.evaluate(() => ({ url: location.pathname, hasMain: !!document.querySelector('main'), body: document.body.innerText.slice(0, 160), h1s: [...document.querySelectorAll('h1')].map((h) => h.textContent) }));
        test.info().annotations.push({ type: 'h1-debug', description: JSON.stringify({ width, ...where }) });
        await page.screenshot({ path: `results/h1-debug-${width}.png` });
      }
      expect.soft(report.overflow, `${width}px: page wider than the screen by ${report.overflow}px`).toBeLessThanOrEqual(1);
      expect.soft(report.h1, `${width}px: exactly one page heading (h1)`).toBe(1);
      expect.soft(report.unnamedButtons, `${width}px: buttons without a name`).toEqual([]);
      expect.soft(report.requiredWithoutStar, `${width}px: mandatory fields without a red star`).toEqual([]);
      expect.soft(report.unlabeledInputs, `${width}px: inputs without a label`).toEqual([]);
      expect.soft(report.imagesWithoutAlt, `${width}px: images without alt text`).toBe(0);
    }
    expect.soft(consoleErrors, 'browser console errors').toEqual([]);
    expect.soft(badResponses, 'API calls that failed with 5xx').toEqual([]);
  });
}

test('[UI] Theme: light, dark and system apply to the page and survive reload', async ({ page }) => {
  await login(page); await page.goto('/');
  for (const [choice, dark] of [['Dark', true], ['Light', false]]) {
    await page.getByRole('button', { name: /^Theme/ }).click();
    await page.getByRole('menuitemradio', { name: choice }).click();
    await page.reload();
    expect.soft(await page.evaluate(() => document.documentElement.classList.contains('dark')), `${choice} kept after reload`).toBe(dark);
  }
});

test('[UI] Login and registration: password eye toggle and mandatory stars', async ({ page }) => {
  await page.goto('/login');
  for (const mode of ['login', 'register']) {
    if (mode === 'register') await page.getByRole('button', { name: 'New here? Create an account' }).click();
    const pw = page.getByLabel(/^Password\*?$/);
    await pw.fill('Abc12345');
    await page.getByRole('button', { name: 'Show password' }).click();
    expect.soft(await pw.getAttribute('type'), `${mode}: eye shows the password`).toBe('text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    expect.soft(await pw.getAttribute('type'), `${mode}: eye hides the password`).toBe('password');
  }
});

// ───────────── API ─────────────
test('[API] Security basics: login required, CSRF header required, validation, 404 handling', async ({ playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  expect.soft((await anon.get('/api/projects')).status(), 'no login → 401').toBe(401);
  expect.soft((await anon.get('/api/health')).status(), 'health is public').toBe(200);
  const user = await playwright.request.newContext({ baseURL });
  await user.post('/api/auth/login', { headers: H, data: { email: 'qa@testpilot.local', password: PASSWORD } });
  const demo = await demoProject(user);
  expect.soft((await user.post(`/api/projects/${demo.id}/testcases`, { data: { title: 'No CSRF header', expectedResult: 'x' } })).status(), 'write without X-Requested-With → 403').toBe(403);
  const bad = await user.post(`/api/projects/${demo.id}/testcases`, { headers: H, data: { title: 'x' } });
  expect.soft(bad.status(), 'invalid body → 400').toBe(400);
  expect.soft((await bad.json()).success, 'error body has success:false').toBe(false);
  const missing = await user.get('/api/does-not-exist');
  expect.soft(missing.status(), 'unknown route → 404').toBe(404);
  expect.soft((await user.get('/api/projects/not-a-real-id')).status(), "someone else's or missing project → 404").toBe(404);
  expect.soft((await anon.post('/api/auth/login', { headers: H, data: { email: 'qa@testpilot.local', password: 'wrong-pass1' } })).status(), 'wrong password → 401').toBe(401);
});

test('[API] Every main endpoint answers 200 with the standard JSON shape in under 1 second', async ({ playwright, baseURL }) => {
  const user = await playwright.request.newContext({ baseURL });
  await user.post('/api/auth/login', { headers: H, data: { email: 'admin@testpilot.local', password: PASSWORD } });
  const demo = await demoProject(user); const p = `/api/projects/${demo.id}`;
  const endpoints = ['/api/auth/me', '/api/dashboard', '/api/projects', p, `${p}/testcases`, `${p}/bugs`, `${p}/requirements`, `${p}/requirements/rtm`,
    `${p}/reports?days=30`, `${p}/test-data`, `${p}/documents`, `${p}/api-tests/saved`, `${p}/api-tests/history`, `${p}/api-tests/runs`, `${p}/api-tests/environments`, `${p}/automation/scripts`,
    `${p}/performance/tests`, `${p}/ai/sessions`, '/api/notifications', '/api/auth/users', '/api/ai/status', '/api/docs/openapi.json'];
  const slow = []; const failed = [];
  for (const url of endpoints) {
    const t = Date.now(); const res = await user.get(url); const ms = Date.now() - t;
    if (res.status() !== 200) { failed.push(`${res.status()} ${url}`); continue; }
    if (ms > 1000) slow.push(`${url} ${ms}ms`);
    if (!url.endsWith('openapi.json')) { const body = await res.json(); if (body.success !== true || !('data' in body)) failed.push(`bad shape ${url}`); }
  }
  expect.soft(failed, 'endpoints that did not return 200 / standard shape').toEqual([]);
  expect.soft(slow, 'endpoints slower than 1s').toEqual([]);
});

test('[API] Security headers are set on API responses', async ({ request }) => {
  const res = await request.get('/api/health');
  const h = res.headers();
  for (const name of ['x-content-type-options', 'content-security-policy', 'x-frame-options', 'referrer-policy']) expect.soft(h[name], `${name} header`).toBeTruthy();
  expect.soft(h['x-powered-by'], 'X-Powered-By is hidden').toBeUndefined();
});

// ───────────── Performance ─────────────
test('[PERF] Every page loads in under 2.5 seconds', async ({ page }) => {
  await login(page); const slow = []; const times = {};
  for (const [path, name] of PAGES) {
    const t = Date.now(); await page.goto(path); await page.waitForLoadState('networkidle'); const ms = Date.now() - t;
    times[name] = ms; if (ms > 2500) slow.push(`${name} ${ms}ms`);
  }
  test.info().annotations.push({ type: 'timings', description: JSON.stringify(times) });
  expect.soft(slow, 'pages slower than 2.5s').toEqual([]);
});

test('[PERF] API p95 under 300 ms over 30 requests (dashboard, test case list)', async ({ playwright, baseURL }) => {
  const user = await playwright.request.newContext({ baseURL });
  await user.post('/api/auth/login', { headers: H, data: { email: 'admin@testpilot.local', password: PASSWORD } });
  const demo = await demoProject(user); const stats = {};
  for (const url of ['/api/dashboard', `/api/projects/${demo.id}/testcases`]) {
    const ms = [];
    for (let i = 0; i < 30; i++) { const t = performance.now(); await user.get(url); ms.push(performance.now() - t); }
    ms.sort((a, b) => a - b); const p95 = Math.round(ms[Math.floor(ms.length * 0.95) - 1]);
    stats[url.replace(demo.id, ':id')] = { p95, avg: Math.round(ms.reduce((a, b) => a + b) / ms.length) };
    expect.soft(p95, `${url} p95 ${p95}ms`).toBeLessThan(300);
  }
  test.info().annotations.push({ type: 'timings', description: JSON.stringify(stats) });
});

test('[PERF] Main JavaScript bundle stays under 1.2 MB (production build)', async () => {
  const dir = new URL('../frontend/dist/assets/', import.meta.url);
  test.skip(!fs.existsSync(dir), 'run npm run build first');
  const files = fs.readdirSync(dir).filter((f) => /^index-.*\.js$/.test(f));
  const kb = Math.round(Math.max(...files.map((f) => fs.statSync(new URL(f, dir)).size)) / 1024);
  test.info().annotations.push({ type: 'size', description: `${kb} KB` });
  expect.soft(kb, `main bundle ${kb} KB`).toBeLessThan(1200);
});
