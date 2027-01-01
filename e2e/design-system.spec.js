import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

const PAGES = ['/', '/projects', '/projects/DEMO', '/testing-gaps', '/releases', '/requirements', '/test-cases', '/test-runs', '/sessions', '/schedules', '/activity', '/test-data', '/documents', '/api-testing', '/automation', '/performance', '/security', '/bugs', '/reports', '/ai-assistant', '/settings', '/docs', '/api-docs', '/design-system'];

// Regression: the dashboard was wider than the screen at 1024 px (the test case distribution list did not fit).
for (const width of [375, 768, 1024, 1440]) {
  test(`every page fits a ${width} px screen and has no script errors`, async ({ page }) => {
    test.setTimeout(90_000); // opens every page once
    const errors = [];
    page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(extra, `${path} is ${extra}px too wide`).toBeLessThanOrEqual(1);
    }
    expect(errors).toEqual([]);
  });
}

// Regression: group labels, module links and the unread badge used to be too pale to read comfortably.
test('design tokens: text colours are readable in both themes', async ({ page }) => {
  await page.goto('/login');
  const failures = await page.evaluate(() => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const root = document.documentElement;
    const luminance = (token) => {
      ctx.fillStyle = token.startsWith('--') ? getComputedStyle(root).getPropertyValue(token).trim() : token;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const text = ['--text', '--text-2', '--muted', '--brand', '--danger', '--warning', '--success', '--info',
      ...['passed', 'failed', 'blocked', 'skipped', 'notrun', 'progress'].map((s) => `--st-${s}`),
      ...['dashboard', 'projects', 'requirements', 'testcases', 'bugs', 'api', 'automation', 'performance', 'ai', 'documents', 'testdata', 'security', 'reports', 'admin'].map((m) => `--m-${m}`)];
    const pairs = [...text.flatMap((t) => [[t, '--card'], [t, '--bg']]), ['--text-2', '--sidebar'], ['--nav-active-text', '--brand-soft'],
      ['#fff', '--brand-btn'], ['#fff', '--brand-btn-hover'], ['#fff', '--danger-btn'], ['--code-text', '--code-bg'], ...[1, 2, 3, 4].map((n) => ['--text', `--login-${n}`]), ['--text-2', '--login-1'], ['--brand', '--login-1'], ['--terminal-text', '--terminal-bg']];
    const bad = [];
    for (const theme of ['light', 'dark']) {
      root.classList.toggle('dark', theme === 'dark');
      for (const [a, b] of pairs) if (ratio(a, b) < 4.5) bad.push(`${theme}: ${a} on ${b} is ${ratio(a, b).toFixed(2)}`);
    }
    return bad;
  });
  expect(failures).toEqual([]);
});

// Regression: secret environment variables were a password field without the eye button.
test('secret environment variables have a show and hide button', async ({ page }) => {
  await login(page);
  await page.goto('/api-testing');
  await page.getByRole('button', { name: 'Environments' }).click();
  await page.getByRole('button', { name: '+ New' }).click();
  await page.getByRole('checkbox', { name: 'Secret' }).check();
  const value = page.getByLabel('Variable value');
  await value.fill('top-secret');
  await expect(value).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(value).toHaveAttribute('type', 'text');
});

test('design system page shows the live components', async ({ page }) => {
  await login(page);
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { name: 'Design system', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Success message' }).click();
  await expect(page.getByText('Test case saved')).toBeVisible();
  await page.getByRole('button', { name: 'Dialog' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the logo shows on the login page, in the app and in the browser tab', async ({ page, request }) => {
  const loaded = () => page.getByTestId('logo-mark').evaluateAll((all) => all.length > 0 && all.every((i) => i.complete && i.naturalWidth > 0));
  await page.goto('/login');
  await expect.poll(loaded).toBe(true);
  await login(page);
  await expect(page.getByRole('link', { name: 'QASaathi home' }).filter({ visible: true }).getByTestId('logo-mark')).toBeVisible();
  await expect.poll(loaded).toBe(true);
  // A missing file would answer with the app's own HTML page, so check the type as well as the status.
  for (const [path, type] of [['/favicon.svg', 'image/svg+xml'], ['/logo.svg', 'image/svg+xml'], ['/favicon.ico', 'image/'], ['/apple-touch-icon.png', 'image/png'], ['/icon-192.png', 'image/png'], ['/icon-512.png', 'image/png'], ['/icon-maskable-512.png', 'image/png'], ['/site.webmanifest', 'json']]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type'], path).toContain(type);
  }
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', '/favicon.svg');
});

test('the S and the tick of the logo share one sea green, and the other letters are dark by day and white by night', async ({ page, request }) => {
  for (const path of ['/logo.svg', '/favicon.svg']) expect(await (await request.get(path)).text(), path).toContain('stroke="#18A581"');
  for (const [theme, text] of [['light', 'rgb(18, 18, 43)'], ['dark', 'rgb(255, 255, 255)']]) {
    await page.goto('/login');
    await page.evaluate((t) => localStorage.setItem('theme', t), theme);
    await page.reload();
    const s = page.getByTestId('logo-s');
    await expect(s).toHaveCSS('color', 'rgb(24, 165, 129)');
    await expect(s).toHaveCSS('font-family', /Logo S/);
    await expect(s.locator('..')).toHaveText('QASaathi');
    await expect(s.locator('..')).toHaveCSS('color', text);
  }
});
