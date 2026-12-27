import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('generate mixed login data, export CSV, save a data set, and run boundary analysis', async ({ page }) => {
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Test Data Generator', exact: true }).click();
  await page.getByRole('button', { name: 'Login credentials' }).click();
  await page.getByLabel('Number of rows').fill('40');
  await page.getByLabel('Seed').fill('123');
  await page.getByRole('button', { name: 'Generate' }).click();
  const preview = page.getByTestId('data-preview');
  await expect(preview).toContainText('40 rows');
  await expect(preview).toContainText('seed 123');
  await expect(preview.getByRole('columnheader', { name: 'expected' })).toBeVisible();

  const [csv] = await Promise.all([page.waitForEvent('download'), preview.getByRole('button', { name: 'CSV' }).click()]);
  expect(csv.suggestedFilename()).toBe('demo-test-data.csv');

  const name = `Login data ${Date.now()}`;
  await page.getByLabel('Data set name').fill(name);
  await page.getByRole('button', { name: 'Save data set' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('40 rows');

  await page.getByLabel('Boundary kind').selectOption('length');
  await page.getByLabel('Minimum').fill('8');
  await page.getByLabel('Maximum').fill('16');
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByTestId('boundaries').getByRole('row')).toHaveCount(9); // header + 8 cases
});
