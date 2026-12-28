import { expect } from '@playwright/test';

export const PASSWORD = process.env.SEED_PASSWORD || 'Demo@12345';

export async function login(page, email = 'qa@testpilot.local') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password\*?$/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}
