import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

// The page can be newer than the server, for example when only half of an update was done. That must never empty the window.
const answer = (page, path, change) => page.route(`**/api${path}`, async (route) => {
  const res = await route.fetch();
  const body = await res.json();
  await route.fulfill({ response: res, json: { ...body, data: change(body.data) } });
});

test('My work still shows when an older server does not send the reviews', async ({ page }) => {
  await answer(page, '/dashboard/my-work', ({ reviews, ...older }) => older);
  await login(page);
  await expect(page.getByRole('region', { name: 'My work' })).toBeVisible();
  await expect(page.getByTestId('stat-Test cases')).toBeVisible();
});

test('one broken card says so and the rest of the dashboard keeps working', async ({ page }) => {
  await answer(page, '/dashboard/my-work', () => ({ runs: null }));
  await login(page);
  await expect(page.getByRole('alert').filter({ hasText: '“My work” could not be shown' })).toContainText('npm run update');
  await expect(page.getByTestId('stat-Test cases')).toBeVisible();
});

test('a broken page says so, and the menu still opens the other pages', async ({ page }) => {
  await login(page);
  await answer(page, '/dashboard*', () => ({}));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This page could not be shown' })).toBeVisible();
  await page.getByRole('link', { name: 'Projects', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await expect(page.getByText('This page could not be shown')).toHaveCount(0);
});
