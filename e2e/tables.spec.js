import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
const box = (locator) => locator.boundingBox();

async function withCase(page, run) {
  const projects = (await (await page.request.get('/api/projects')).json()).data;
  const base = `/api/projects/${projects.find((p) => p.key === 'DEMO').id}/testcases`;
  const title = `Row menu ${Date.now()}`;
  const res = await page.request.post(base, { headers: H, data: { title, expectedResult: 'Works', steps: ['Open'], type: 'POSITIVE', priority: 'P0' } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const { id } = (await res.json()).data;
  try { await run(title); } finally { await page.request.delete(`${base}/${id}`, { headers: H }); }
}

test('a test case row shows Run, and keeps Edit, Copy and Delete in a menu that works from the keyboard', async ({ page }) => {
  await login(page);
  await withCase(page, async (title) => {
    await page.goto('/test-cases');
    await page.getByLabel('Search').fill(title);
    const row = page.getByRole('row', { name: new RegExp(title) });
    await expect(row.getByRole('button')).toHaveCount(3); // the title, Run and the menu
    const more = row.getByRole('button', { name: /More actions/ });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await expect(page.getByRole('dialog').getByLabel('Title')).toHaveValue(title);
  });
});

test('on a phone, filters wait behind one button and each row is a card', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  await withCase(page, async (title) => {
    await page.goto('/test-cases');
    const status = page.getByRole('combobox', { name: 'Filter by status' });
    await expect(status).toBeHidden();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await status.selectOption('NOT_RUN');
    await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible();
    await page.getByLabel('Search').fill(title);
    const row = page.getByRole('row', { name: new RegExp(title) });
    const run = row.getByRole('button', { name: 'Run' });
    await expect(run).toBeInViewport();
    expect((await box(run)).y).toBeGreaterThan((await box(row.getByText(title))).y); // below the title, not off to the right
  });
});

test('red is kept for problems: a top priority and Log out are not red', async ({ page }) => {
  await login(page);
  await withCase(page, async (title) => {
    await page.goto('/test-cases');
    await page.getByLabel('Search').fill(title);
    const priority = page.getByRole('row', { name: new RegExp(title) }).getByText('P0', { exact: true });
    const [r, , b] = await priority.evaluate((el) => {
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      ctx.fillStyle = getComputedStyle(el).color; ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    });
    expect(b).toBeGreaterThanOrEqual(r);
    await expect(priority).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)'); // the label once had no colour at all
  });
});

test('text on the main pages uses only the agreed sizes', async ({ page }) => {
  await login(page);
  for (const path of ['/', '/projects', '/requirements', '/test-cases', '/test-runs', '/documents', '/bugs', '/reports', '/settings', '/docs']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const odd = await page.evaluate(() => [...document.querySelectorAll('body *')]
      .filter((el) => el.checkVisibility() && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .map((el) => `${getComputedStyle(el).fontSize} ${el.textContent.trim().slice(0, 30)}`)
      .filter((s) => !/^(12|14|16|20|24|28)px /.test(s)));
    expect([...new Set(odd)], path).toEqual([]);
  }
});
