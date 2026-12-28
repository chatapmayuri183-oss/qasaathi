import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('theme: Light, Dark and System are saved and survive a refresh', async ({ page }) => {
  await login(page);
  const html = page.locator('html');
  await page.getByRole('button', { name: /^Theme/ }).click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  await expect(html).toHaveClass(/dark/);
  await page.reload();
  await expect(html).toHaveClass(/dark/); // no flash back to light
  await page.getByRole('button', { name: /^Theme/ }).click();
  await page.getByRole('menuitemradio', { name: 'Light' }).click();
  await expect(html).not.toHaveClass(/dark/);

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByRole('button', { name: /^Theme/ }).click();
  await page.getByRole('menuitemradio', { name: 'System' }).click();
  await expect(html).toHaveClass(/dark/); // follows the operating system
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).not.toHaveClass(/dark/);
});

test('phone: menu opens over part of the page and closes with the arrow, Escape or after navigating', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page);
  const drawer = page.getByRole('dialog', { name: 'Main navigation' });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(drawer).toBeVisible();
  const box = await drawer.locator('aside').boundingBox();
  expect(box.width).toBeLessThan(375 * 0.75); // never covers the whole screen
  await page.getByRole('button', { name: 'Close menu' }).click();
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Open menu' }).click();
  await drawer.getByRole('link', { name: 'Bug Management', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bug Management' })).toBeVisible();
  await expect(drawer).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('desktop: sidebar collapses to icons and the choice is remembered', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Test Cases', exact: true })).toBeVisible(); // still reachable by its label
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
});

test('documentation: links open the right page, search filters, user menu logs out', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Documentation' }).first().click();
  await expect(page.getByRole('heading', { name: 'Documentation' })).toBeVisible();
  await page.getByRole('link', { name: 'Open AI QA Assistant' }).click();
  await expect(page.getByRole('heading', { name: 'AI QA Assistant' })).toBeVisible();

  await page.goto('/docs');
  await page.getByPlaceholder(/Search the documentation/).fill('traceability');
  await expect(page.getByRole('heading', { name: 'Requirements', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Security Testing', level: 2 })).toHaveCount(0);

  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
});

test('password eye shows and hides the password; mandatory fields show a red star', async ({ page }) => {
  await page.goto('/login');
  const pw = page.getByLabel(/^Password\*?$/);
  await pw.fill('Secret123');
  await expect(pw).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(pw).toHaveAttribute('type', 'text');
  await expect(pw).toHaveValue('Secret123');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(pw).toHaveAttribute('type', 'password');
  // Every required input on the form has a star next to its label.
  const required = await page.locator('input[required]').count();
  const stars = await page.locator('form span[aria-hidden="true"]').filter({ hasText: '*' }).count();
  expect(stars).toBe(required);
});
