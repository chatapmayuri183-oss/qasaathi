import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('automation lab: add examples, run a script in the worker, see results and screenshots', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, 'admin@testpilot.local'); // admins can run scripts
  await page.getByRole('navigation').getByRole('link', { name: 'Automation Lab', exact: true }).click();
  await page.getByRole('button', { name: 'Add example scripts' }).click();
  await page.getByRole('button', { name: /^Product search/ }).click();
  await expect(page.getByLabel('Script code')).toHaveValue(/search filters products/);
  await page.getByRole('button', { name: 'Save and run' }).click();
  await expect(page.getByTestId('run-state')).toHaveText('PASSED', { timeout: 60_000 });
  await expect(page.getByTestId('run-view')).toContainText('search with no match shows an empty state');
  await expect(page.getByTestId('run-view').getByRole('img').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download HTML report (.zip)' })).toBeVisible();
});

test('unsafe code is refused before it runs', async ({ page }) => {
  await login(page, 'admin@testpilot.local');
  await page.getByRole('navigation').getByRole('link', { name: 'Automation Lab', exact: true }).click();
  await page.getByRole('button', { name: 'New script' }).click();
  await page.getByLabel('Script name').fill(`Unsafe ${Date.now()}`);
  await page.getByLabel('Script code').fill("import { test } from '@playwright/test';\ntest('x', async () => { console.log(process.env.DATABASE_URL); });");
  await page.getByRole('button', { name: 'Save and run' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'process.* is not allowed' })).toBeVisible();
  await expect(page.getByTestId('run-view')).toHaveCount(0);
});
