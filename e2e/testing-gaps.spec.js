import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
async function start(page) {
  await page.goto('/login');
  const n = Date.now();
  const post = async (url, data) => (await (await page.request.post(url, { headers: H, data })).json()).data;
  await post('/api/auth/register', { name: 'Gita Gap', email: `e2e-gap-${n}@testpilot.local`, password: PASSWORD });
  const key = `G${n.toString(36).slice(-6)}`.toUpperCase();
  const project = await post('/api/projects', { name: `Gaps ${key}`, key });
  return { key, post, base: `/api/projects/${project.id}` };
}

test('a changed requirement marks its test case, and a click says it is still right', async ({ page }) => {
  const { key, post, base } = await start(page);
  await post(`${base}/requirements`, { title: 'Lock after 5 tries' });
  await post(`${base}/testcases`, { title: 'Locks the account', steps: ['Try'], expectedResult: 'Locked', requirementRef: `${key}-REQ-001` });
  await page.goto('/requirements');
  await page.getByRole('button', { name: `More actions for ${key}-REQ-001` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.locator('[name=title]').fill('Lock after 3 tries');
  await page.getByRole('button', { name: 'Save requirement' }).click();
  await expect(page.getByText('1 test case is marked “Check again”')).toBeVisible();
  await page.goto('/test-cases');
  await expect(page.getByRole('row', { name: /Locks the account/ })).toContainText('Check again');
  await page.getByRole('button', { name: 'Show them' }).click();
  await page.getByRole('button', { name: 'Locks the account' }).click();
  await page.getByRole('button', { name: 'It is still right' }).click();
  await expect(page.getByRole('dialog').getByText('Check again')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('link', { name: `${key}-REQ-001` }).click();
  await expect(page.getByRole('dialog')).toContainText('Lock after 3 tries');
});

test('find a gap without AI, reject it with a reason, and write the test for another', async ({ page }) => {
  const { key, post, base } = await start(page);
  await post(`${base}/requirements`, { title: 'Guests can pay' });
  await post(`${base}/requirements`, { title: 'Old printer support' });
  await page.goto('/testing-gaps');
  await page.getByRole('button', { name: 'Check my testing' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Old printer' }).getByRole('button', { name: 'Reject' }).click();
  await page.locator('[name=reason]').fill('Nobody uses it');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('tab', { name: 'Rejected (1)' }).click();
  await expect(page.getByText('Nobody uses it')).toBeVisible();
  await page.getByRole('tab', { name: 'Open (1)' }).click();
  await page.getByRole('link', { name: 'Write a test' }).click();
  await expect(page.getByLabel('Requirement ID')).toHaveValue(`${key}-REQ-001`);
});

test('a bug found by a customer: say why it was missed and add the suggested test case', async ({ page }) => {
  const { key } = await start(page);
  await page.goto('/bugs');
  await page.getByRole('button', { name: 'Report bug' }).click();
  await page.locator('[name=title]').fill('Two coupons give a negative total');
  await page.locator('[name=foundBy]').selectOption('CUSTOMER');
  await page.locator('[name=steps]').fill('1. Add coupon A\n2. Add coupon B');
  await page.locator('[name=expectedResult]').fill('Total is never below 0');
  await page.getByRole('button', { name: 'Submit bug' }).click();
  await page.getByRole('button', { name: 'Two coupons give a negative total' }).click();
  await page.locator('[name=missedReason]').selectOption('NO_TEST');
  await page.getByRole('button', { name: 'Save reason' }).click();
  await expect(page.getByText('Reason saved')).toBeVisible();
  await page.getByRole('link', { name: 'Add the suggested test case' }).click();
  await expect(page.getByLabel('Step 2', { exact: true })).toHaveValue('Add coupon B');
  await page.getByRole('button', { name: 'Save test case' }).click();
  await expect(page.getByText(`Linked to ${key}-BUG-001`)).toBeVisible();
  await page.goto(`/bugs/${key}-BUG-001`);
  await expect(page.getByRole('dialog')).toContainText(`from ${key}-TC-001`);
  await page.goto('/reports');
  await expect(page.getByText('Bugs that customers found (1)')).toBeVisible();
});
