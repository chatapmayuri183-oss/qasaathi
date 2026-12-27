import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('environment variables + a collection run against TestPilot\'s own API', async ({ page }) => {
  const stamp = Date.now();
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'API Testing', exact: true }).click();

  await page.getByRole('button', { name: 'Environments' }).click();
  await page.getByRole('button', { name: '+ New' }).click();
  await page.getByLabel('Environment name').fill(`Local ${stamp}`);
  await page.getByLabel('Variable value').first().fill('http://localhost:4000');
  await page.getByRole('button', { name: 'Save environment' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Environment', { exact: true }).selectOption({ label: `Local ${stamp}` });

  const collection = `Health ${stamp}`;
  await page.getByLabel('Request URL').fill('{{baseUrl}}/api/health');
  await page.getByRole('tab', { name: 'Assertions' }).click();
  await page.getByRole('button', { name: 'Add assertion' }).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('response')).toContainText('✓ Status is 200');
  await expect(page.getByTestId('response')).toContainText('http://localhost:4000/api/health');

  await page.getByLabel('Request name').fill('Health check');
  await page.getByLabel('Collection', { exact: true }).fill(collection);
  await page.getByRole('button', { name: 'Save current request' }).click();
  await page.getByRole('button', { name: `Run collection ${collection}` }).click();
  await expect(page.getByTestId('run-results')).toContainText('1. Health check');
  await expect(page.getByRole('heading', { name: `Run: ${collection} — 1/1 passed` })).toBeVisible();
});
