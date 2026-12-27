import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('performance lab: run a smoke test and see live results', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Performance Testing', exact: true }).click();
  await page.getByRole('button', { name: 'Smoke', exact: true }).click();
  await page.getByLabel('Stage 1 duration').fill('4');
  await page.getByLabel('Stage 1 virtual users').fill('2');
  await page.getByLabel('Engine').selectOption('builtin');
  await page.getByRole('button', { name: 'Run test' }).click();
  await expect(page.getByTestId('perf-state')).toHaveText('PASSED', { timeout: 60_000 });
  await expect(page.getByTestId('perf-summary')).toContainText('Req/s');
  await expect(page.getByText('✓ p95 response time')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download k6 script' }).click()]);
  expect(file.suggestedFilename()).toMatch(/\.k6\.js$/);
});

test('load tests against unapproved sites are refused', async ({ page }) => {
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Performance Testing', exact: true }).click();
  await page.getByLabel('Target URL').fill('https://example.com/');
  await page.getByRole('button', { name: 'Run test' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Load tests can only target' })).toBeVisible();
});
