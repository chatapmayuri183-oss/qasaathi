import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

// The free server sleeps when nobody uses it. Until it is up, the host answers with its own HTML page or an error.
const sleepFor = async (page, answers) => {
  let left = answers;
  await page.route('**/api/auth/me', (route) => (left-- > 0
    ? route.fulfill({ status: 503, contentType: 'text/html', body: '<h1>Service starting</h1>' }) : route.continue()));
};

test('while the server starts, the login form is ready and the login is sent once it is up', async ({ page }) => {
  await sleepFor(page, 3);
  await page.goto('/login');
  await expect(page.getByText('TestPilot is starting up')).toBeVisible();
  await page.getByLabel('Email').fill('qa@testpilot.local');
  await page.getByLabel(/^Password\*?$/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 });
});

test('a normal first visit goes straight to the login form, without the starting message', async ({ page }) => {
  await page.goto('/test-cases');
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
  await expect(page.getByText('TestPilot is starting up')).toHaveCount(0);
});
