import { test, expect } from '@playwright/test';

const PASSWORD = process.env.SEED_PASSWORD || 'Demo@12345';

async function login(page, email) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password\*?$/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test('wrong password shows an error', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('qa@testpilot.local');
  await page.getByLabel(/^Password\*?$/).fill('not-the-password1');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
});

test('create a test case, fail it, and report a bug from the failure', async ({ page }) => {
  const title = `Checkout total ${Date.now()}`;
  await login(page, 'qa@testpilot.local');
  await page.getByRole('navigation').getByRole('link', { name: 'Test Cases', exact: true }).click();
  await page.getByRole('button', { name: 'New test case' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Step 1', { exact: true }).fill('Add an item');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Open the cart');
  await page.locator('[name=expectedResult]').fill('Total is correct');
  await page.getByRole('button', { name: 'Save test case' }).click();

  await page.getByRole('row', { name: title }).getByRole('button', { name: 'Run' }).click();
  await page.getByLabel(/Actual result/).fill('Total is doubled');
  await page.getByRole('button', { name: 'Mark Failed' }).click();
  await page.getByRole('button', { name: 'Report bug from this failure' }).click();
  await page.getByRole('button', { name: 'Submit bug' }).click();
  await expect(page.getByRole('row', { name: title })).toContainText('New');
});

test('API tester sends a request and checks the status', async ({ page }) => {
  await login(page, 'qa@testpilot.local');
  await page.getByRole('navigation').getByRole('link', { name: 'API Testing', exact: true }).click();
  await page.getByLabel('Request URL').fill('http://localhost:4000/api/health');
  await page.getByRole('tab', { name: 'Assertions' }).click();
  await page.getByRole('button', { name: 'Add assertion' }).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('response')).toContainText('✓ Status is 200');
});

test('viewer cannot create test cases', async ({ page }) => {
  await login(page, 'viewer@testpilot.local');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'User Management', exact: true })).toHaveCount(0);
  await page.getByRole('navigation').getByRole('link', { name: 'Test Cases', exact: true }).click();
  await page.getByLabel('Search').fill('DEMO-TC-001');
  await expect(page.getByRole('row', { name: /DEMO-TC-001/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New test case' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Run' })).toHaveCount(0);
});
