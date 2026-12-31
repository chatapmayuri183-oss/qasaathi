import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

// The page links that are always on screen: sidebar, top bar and account menu. The logo is left out: it links home on every site.
const shellLinks = (page) => page.locator('aside a, header a, [role="menu"][aria-label="Account"] a')
  .evaluateAll((all) => all.filter((a) => a.checkVisibility() && a.getAttribute('aria-label') !== 'Plimsure home')
    .map((a) => a.getAttribute('href').replace(/^\/projects\/.+/, '/projects/CURRENT')));

const ADMIN_PAGES = ['/', '/projects', '/requirements', '/test-cases', '/test-runs', '/test-data', '/documents', '/api-testing', '/automation', '/performance', '/security',
  '/sessions', '/schedules', '/releases', '/testing-gaps', '/projects/CURRENT', '/bugs', '/reports', '/ai-assistant', '/users', '/api-docs', '/docs', '/settings'].sort();

// Regression: Documentation was in the sidebar, the top bar and the account menu; Settings was in two places.
test('every page has exactly one link in the menus, on desktop and phone', async ({ page }) => {
  await login(page, 'admin@testpilot.local');
  await page.getByRole('button', { name: /Account menu/ }).click();
  expect((await shellLinks(page)).sort()).toEqual(ADMIN_PAGES);
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: /Account menu/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeVisible();
  const outside = await shellLinks(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = await page.getByRole('dialog', { name: 'Main navigation' }).locator('nav a').evaluateAll((all) => all.map((a) => a.getAttribute('href').replace(/^\/projects\/.+/, '/projects/CURRENT')));
  expect([...outside, ...drawer].sort()).toEqual(ADMIN_PAGES);
});

test('documentation opens from the question mark, settings from the account menu, and search finds both', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Documentation', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Documentation', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Documentation', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  // The theme switch and the AI status each live in one place, not here.
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'AI assistant' })).toHaveCount(0);

  for (const name of ['Documentation', 'Settings']) {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Jump to page' }).fill(name);
    await expect(page.getByRole('option', { name })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }
});

test('dashboard shows test case status once, and each quick action opens what it names', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Test case status' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Test case distribution' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /New project/ })).toHaveCount(1);

  for (const [link, dialog] of [[/New project/, 'New project'], [/Add test case/, 'New test case'], [/Report a bug/, 'Report bug']]) {
    await page.goto('/');
    await page.getByRole('main').getByRole('link', { name: link }).last().click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: dialog })).toBeVisible();
  }
  await page.goto('/');
  await page.getByRole('link', { name: /Check coverage/ }).click();
  await expect(page.getByRole('tab', { name: 'Traceability matrix' })).toHaveAttribute('aria-selected', 'true');
  await page.goto('/');
  await page.getByRole('link', { name: /Ask the AI/ }).click();
  await expect(page.getByRole('radio', { name: 'Ask a QA question' })).toHaveAttribute('aria-checked', 'true');
});

test('a form opened from the dashboard does not open again after a refresh', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: /Add test case/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'New test case' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('viewers do not see quick actions they cannot use', async ({ page }) => {
  await login(page, 'viewer@testpilot.local');
  await expect(page.getByRole('link', { name: /Check coverage/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /New project|Add test case|Report a bug|Ask the AI/ })).toHaveCount(0);
});

// Regression: Reports and Requirements offered the same coverage file.
test('the coverage CSV is exported from Requirements only', async ({ page }) => {
  await login(page);
  await page.goto('/reports');
  await expect(page.getByRole('link', { name: 'Defects', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Coverage', exact: true })).toHaveCount(0);
  await page.goto('/requirements');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export matrix CSV' }).click()]);
  expect(file.suggestedFilename()).toBe('DEMO-traceability-matrix.csv');
});

// Regression: on a phone these two panels were cut off at the left edge.
test('phone: page search and notifications open fully on screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page);
  const inside = async (panel) => {
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  };
  await page.getByRole('button', { name: 'Jump to page' }).click();
  await inside(page.locator('#page-search-list'));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await inside(page.getByRole('dialog', { name: 'Notifications' }));
});
