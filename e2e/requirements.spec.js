import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('requirement → link a test → run it → traceability shows Passing', async ({ page }) => {
  const stamp = Date.now();
  const reqTitle = `Guest can checkout ${stamp}`;
  const caseTitle = `Guest checkout succeeds ${stamp}`;
  await login(page);

  await page.getByRole('navigation').getByRole('link', { name: 'Test Cases', exact: true }).click();
  await page.getByRole('button', { name: 'New test case' }).click();
  await page.getByLabel('Title').fill(caseTitle);
  await page.getByLabel('Test steps (one per line)').fill('Add item\nCheckout as guest');
  await page.getByLabel('Expected result').fill('Order placed');
  await page.getByRole('button', { name: 'Save test case' }).click();

  await page.getByRole('navigation').getByRole('link', { name: 'Requirements', exact: true }).click();
  await page.getByRole('button', { name: 'New requirement' }).click();
  await page.getByLabel('Title').fill(reqTitle);
  await page.getByLabel(/Acceptance criteria/).fill('Guest pays without an account');
  await page.getByRole('button', { name: 'Save requirement' }).click();
  const row = page.getByRole('row', { name: new RegExp(reqTitle) });
  await expect(row).toContainText('Uncovered');

  await row.getByRole('button', { name: 'Link tests' }).click();
  await page.getByLabel('Search test cases').fill(String(stamp));
  await page.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Save links' }).click();
  await expect(row).toContainText('Not run');

  await page.getByRole('navigation').getByRole('link', { name: 'Test Cases', exact: true }).click();
  await page.getByRole('row', { name: new RegExp(caseTitle) }).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByText(/Requirements: .*Guest can checkout/)).toBeVisible();
  await page.getByRole('button', { name: 'Mark Passed' }).click();

  await page.getByRole('navigation').getByRole('link', { name: 'Requirements', exact: true }).click();
  await page.getByRole('tab', { name: 'Traceability matrix' }).click();
  await expect(page.getByTestId('rtm').getByRole('row', { name: new RegExp(reqTitle) })).toContainText('Passing');
});

test('"Write tests with AI" on a requirement opens the assistant prefilled and linked', async ({ page }) => {
  await page.route('**/api/ai/status', (route) => route.fulfill({ json: { success: true, data: { configured: true, provider: 'groq', label: 'Groq', model: 'm' } } }));
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Requirements', exact: true }).click();
  await page.getByRole('button', { name: 'New requirement' }).click();
  await page.getByLabel('Title').fill('Password reset by email');
  await page.getByRole('button', { name: 'Save requirement' }).click();
  await page.getByRole('row', { name: /Password reset by email/ }).first().getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: 'Write tests with AI' }).click();
  await expect(page.getByLabel('Message')).toHaveValue(/Requirement DEMO-REQ-\d+: Password reset by email/);
  await expect(page.getByRole('status').filter({ hasText: 'will be linked to' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Generate test cases' })).toHaveAttribute('aria-checked', 'true');
});
