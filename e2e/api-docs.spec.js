import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('API docs list endpoints and "Try it" calls the API as the logged-in user', async ({ page }) => {
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'API Docs', exact: true }).click();
  await page.getByLabel('Filter endpoints').fill('/auth/me');
  await page.getByRole('button').filter({ hasText: 'Current user' }).click();
  await page.getByRole('button', { name: 'Try it' }).click();
  await expect(page.getByTestId('try-result')).toContainText('HTTP 200');
  await expect(page.getByTestId('try-result')).toContainText('qa@testpilot.local');
});
