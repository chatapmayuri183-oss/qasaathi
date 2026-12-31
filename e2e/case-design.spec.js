import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
async function start(page) {
  await page.goto('/login');
  const n = Date.now();
  const post = async (url, data) => (await (await page.request.post(url, { headers: H, data })).json()).data;
  await post('/api/auth/register', { name: 'Asha Lead', email: `design-${n}@testpilot.local`, password: PASSWORD });
  const key = `D${n.toString(36).slice(-6)}`.toUpperCase();
  const project = await post('/api/projects', { name: `Design ${key}`, key });
  return { post, key, base: `/api/projects/${project.id}`, n };
}

test('shared steps and data rows: write them once, use them in a test case, and give each row its result', async ({ page }) => {
  await start(page);
  await page.goto('/test-cases');
  await page.getByRole('button', { name: 'Shared steps' }).click();
  await page.getByRole('button', { name: 'New shared steps' }).click();
  await page.locator('[name=name]').fill('Log in');
  await page.getByLabel('Step 1', { exact: true }).fill('Enter the password');
  await page.getByRole('button', { name: 'Save shared steps' }).click();
  await expect(page.getByRole('dialog')).toContainText('used by 0 test cases');
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'New test case' }).click();
  await page.locator('[name=title]').fill('Pay by card');
  await page.getByLabel('Add shared steps').selectOption({ label: 'Log in' });
  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByLabel('Step 2', { exact: true }).fill('Pay with {{card}}');
  await page.getByRole('button', { name: 'Add data rows' }).click();
  // Cells copied from Excel.
  await page.getByLabel('Name of column 1').evaluate((el) => { const d = new DataTransfer(); d.setData('text', 'card\tresult\nVisa\tpaid\nExpired\trefused\n'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await expect(page.getByLabel('Row 2, column 2')).toHaveValue('refused');
  await page.locator('[name=expectedResult]').fill('Order is {{result}}');
  await page.getByRole('button', { name: 'Save test case' }).click();

  await page.getByRole('row', { name: /Pay by card/ }).getByRole('button', { name: 'Run' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('1. Enter the password');
  await expect(dialog).toContainText('2. Pay with Visa');
  await dialog.getByRole('button', { name: 'Expired' }).click();
  await expect(dialog).toContainText('Order is refused');
  await page.getByLabel('Result of data row 2').selectOption('FAILED');
  await page.getByRole('button', { name: 'Mark Passed' }).click();
  await expect(page.getByText(/cannot pass while a step or a data row/)).toBeVisible();
  await page.getByLabel(/Actual result/).fill('It was paid');
  await page.getByRole('button', { name: 'Mark Failed' }).click();
  await page.getByRole('button', { name: 'Report bug from this failure' }).click();
  await expect(page.locator('[name=steps]')).toHaveValue(/Fails with:\ncard: Expired, result: refused/);
});

test('own fields, versions and a review by a second person', async ({ page, browser }) => {
  const { post, key, base, n } = await start(page);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Manage' }).click();
  const fields = page.getByRole('region', { name: 'Your own fields' });
  await fields.getByRole('button', { name: 'Add field' }).click();
  await fields.locator('[name=name]').fill('Browser');
  await fields.getByLabel('Kind of value').selectOption('SELECT');
  await fields.locator('[name=options]').fill('Chrome\nSafari');
  await fields.getByRole('button', { name: 'Save field' }).click();
  await expect(fields).toContainText('Browser · test cases · List of choices');
  await page.getByLabel('Review of test cases').selectOption('true');
  await page.getByRole('button', { name: 'Save project' }).click();

  await page.goto('/test-cases');
  await page.getByRole('button', { name: 'New test case' }).click();
  await page.locator('[name=title]').fill('Works in Safari');
  await page.getByLabel('Step 1', { exact: true }).fill('Open the shop');
  await page.getByLabel('Browser').selectOption('Safari');
  await page.locator('[name=expectedResult]').fill('It opens');
  await page.getByRole('button', { name: 'Save test case' }).click();
  await expect(page.getByRole('row', { name: /Works in Safari/ })).toContainText('Not reviewed');
  await page.getByRole('row', { name: /Works in Safari/ }).getByRole('button', { name: `More actions for ${key}-TC-001` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByLabel('Browser')).toHaveValue('Safari');
  await page.getByLabel('Step 1', { exact: true }).fill('Open the start page');
  await page.getByRole('button', { name: 'Save test case' }).click();

  const other = await (await browser.newContext()).newPage();
  await other.goto('/login');
  await other.request.post('/api/auth/register', { headers: H, data: { name: 'Ravi Reviewer', email: `ravi-${n}@testpilot.local`, password: PASSWORD } });
  await post(`${base}/members`, { email: `ravi-${n}@testpilot.local`, role: 'TESTER' });
  await page.goto(`/test-cases/${key}-TC-001`);
  await page.getByRole('button', { name: 'Version 2' }).click();
  await expect(page.getByTestId('version')).toContainText('Removed: Open the shop');
  await page.getByRole('dialog', { name: undefined }).last().getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Ask for a review' }).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('by Ravi Reviewer');

  await other.goto('/');
  await other.getByRole('region', { name: 'My work' }).getByRole('link', { name: 'Works in Safari' }).click();
  await other.getByRole('button', { name: 'Approve' }).click();
  await expect(other.getByRole('region', { name: 'Review' })).toContainText('Approved');
});

test('an exploratory session: take notes, make a bug from one, finish', async ({ page }) => {
  await start(page);
  await page.goto('/test-runs');
  await page.getByRole('link', { name: 'Exploratory sessions' }).click();
  await page.getByRole('button', { name: 'Start a session' }).click();
  await page.locator('[name=charter]').fill('Break the coupon box');
  await page.getByRole('button', { name: 'Start the timer' }).click();
  await page.getByRole('radio', { name: 'Problem' }).click();
  await page.getByLabel('What did you see?').fill('Two coupons give a negative total');
  await page.keyboard.press('Enter');
  const notes = page.getByRole('region', { name: 'Notes' });
  await expect(notes).toContainText('Two coupons give a negative total');
  await notes.getByRole('button', { name: 'Report bug' }).click();
  await page.getByRole('button', { name: 'Submit bug' }).click();
  await expect(notes.getByRole('link', { name: /-BUG-001/ })).toBeVisible();
  await page.getByRole('button', { name: 'Finish session' }).click();
  await expect(page.getByText('Finished', { exact: true })).toBeVisible();
  await expect(page.getByLabel('What did you see?')).toHaveCount(0);
  await page.getByRole('link', { name: /All exploratory sessions/ }).click();
  await expect(page.getByRole('article')).toContainText('1 note · 1 bug');
});
