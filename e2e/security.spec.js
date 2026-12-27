import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('security lab: self-assessment, SQL injection demo, and XSS vulnerable vs fixed', async ({ page }) => {
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Security Testing', exact: true }).click();

  await page.getByRole('button', { name: 'Run self-assessment' }).click();
  await expect(page.getByTestId('self-score')).toContainText('checks passed');
  await expect(page.getByRole('cell', { name: 'Fail', exact: true })).toHaveCount(0);

  await page.getByRole('tab', { name: 'SQL injection lab' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByTestId('sqli-login')).toContainText('Logged in as admin');
  await page.getByRole('radio', { name: 'Fixed code (parameters)' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByTestId('sqli-login')).toHaveText('Login refused');

  await page.getByRole('tab', { name: 'XSS lab' }).click();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByTestId('xss-result')).toHaveText('Script executed: this page is vulnerable to XSS.');
  await page.getByRole('radio', { name: 'Fixed: output escaped' }).click();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.frameLocator('iframe[title="Sandbox shop search page"]').getByText('Mode: escaped')).toBeVisible();
  await expect(page.getByTestId('xss-result')).toHaveText('No script ran (yet). Escaping or CSP stopped it.');
  await page.getByRole('radio', { name: 'Not escaped, but CSP blocks scripts' }).click();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.frameLocator('iframe[title="Sandbox shop search page"]').getByText('Mode: csp')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('xss-result')).toHaveText('No script ran (yet). Escaping or CSP stopped it.');

  await page.getByRole('tab', { name: 'Rate limits' }).click();
  await page.getByRole('button', { name: 'Run burst' }).click();
  await expect(page.getByTestId('rate-result')).toContainText('Rate limit kicked in at request 6');
});
