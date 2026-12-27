import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('reports page shows live numbers, switches period and exports Excel', async ({ page }) => {
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Reports & Analytics', exact: true }).click();
  await expect(page.getByTestId('kpi-Executed')).toContainText('%');
  await expect(page.getByRole('heading', { name: 'Defects' })).toBeVisible();
  await page.getByLabel('Report period').selectOption('all');
  await expect(page.getByTestId('kpi-Runs')).toContainText('All time');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Excel \(all tables\)/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/^DEMO-report-alld-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Defects', exact: true }).click()]);
  expect(csv.suggestedFilename()).toBe('DEMO-defects-report.csv');
});
