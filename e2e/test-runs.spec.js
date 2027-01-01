import { test, expect } from '@playwright/test';
import writeExcel from 'write-excel-file/node';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
/** A new account for each test, so the demo account keeps only the demo project that other tests expect. */
async function login(page) {
  const email = `e2e-${Date.now()}@testpilot.local`;
  await page.goto('/login');
  await page.request.post('/api/auth/register', { headers: H, data: { name: 'E2E Tester', email, password: PASSWORD } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  return email;
}
/** A project of its own for each test, so results never depend on other tests. */
async function newProject(page, cases = []) {
  const key = `T${Date.now().toString(36).slice(-6)}`.toUpperCase();
  const post = async (url, data) => (await (await page.request.post(url, { headers: H, data })).json()).data;
  const project = await post('/api/projects', { name: `Project ${key}`, key });
  const base = `/api/projects/${project.id}`;
  const made = [];
  for (const title of cases) made.push(await post(`${base}/testcases`, { title, steps: ['Open', 'Check'], expectedResult: 'Works' }));
  await page.evaluate((id) => localStorage.setItem('project', id), project.id);
  return { key, base, cases: made, post };
}

test('start a run, record results with the keyboard, report a bug, and check the fix', async ({ page }) => {
  await login(page);
  const { key } = await newProject(page, ['Alpha', 'Beta', 'Gamma']);
  await page.goto('/test-runs');
  await page.getByRole('button', { name: 'New test run' }).click();
  await page.getByLabel('Name').fill('Release 2.4 regression');
  await page.locator('select[name=releaseId]').selectOption('new');
  await page.getByLabel('New release name').fill('2.4');
  await page.getByLabel('Build or version').fill('2.4.1');
  await expect(page.getByText('3 test cases will be in this run')).toBeVisible();
  await page.getByRole('button', { name: 'Start test run' }).click();
  await expect(page.getByRole('heading', { name: 'Release 2.4 regression' })).toBeVisible();
  await expect(page).toHaveURL(`/test-runs/${key}-RUN-001`);

  await page.getByRole('button', { name: 'Start testing' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(`${key}-TC-001 — Alpha`)).toBeVisible();
  await page.keyboard.press('p');
  await expect(dialog.getByText(`${key}-TC-002 — Beta`)).toBeVisible();
  await page.keyboard.press('f'); // needs an actual result first
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.keyboard.type('spb crash'); // letters typed in the box do not record anything
  await dialog.getByRole('button', { name: 'Mark Failed' }).click();
  await dialog.getByRole('button', { name: 'Report bug from this failure' }).click();
  await expect(page.getByLabel('Actual result')).toHaveValue('spb crash');
  await page.getByRole('button', { name: 'Submit bug' }).click();
  await page.getByRole('button', { name: /TC-002 failed: Beta/ }).click();
  await expect(page.getByRole('dialog')).toContainText('build 2.4.1');

  await page.getByRole('combobox', { name: 'Assignee' }).selectOption({ index: 1 });
  for (const s of ['Assigned', 'In Progress', 'Fixed']) await page.getByRole('dialog').getByRole('button', { name: s, exact: true }).click();
  await page.getByRole('link', { name: `Run ${key}-TC-002` }).click();
  await page.getByRole('button', { name: 'Mark Passed' }).click();
  await page.getByRole('button', { name: `Mark ${key}-BUG-001 verified` }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is now Verified' })).toBeVisible();

  // The run still shows what was found in it, whatever happened later.
  await page.goto(`/test-runs/${key}-RUN-001`);
  await expect(page.getByRole('row', { name: /Beta/ })).toContainText('Failed');
  await expect(page.getByRole('img', { name: /2 of 3 tests done/ })).toBeVisible();
});

test('import an Excel file whose columns have other names', async ({ page }) => {
  await login(page);
  const { key } = await newProject(page);
  const cell = (value) => ({ value, type: String });
  const file = await writeExcel([
    ['Test Scenario', 'Test Steps', 'Expected Outcome', 'Priority'].map(cell),
    ['Log in with a valid user', '1. Open\n2. Sign in', 'Dashboard opens', 'Showstopper'].map(cell),
    ['Log out', 'Press Log out', 'Login page opens', 'High'].map(cell),
  ]).toBuffer();
  await page.goto('/test-cases');
  await page.getByRole('button', { name: 'Import Excel or CSV' }).click();
  await page.getByLabel('Excel or CSV file').setInputFiles({ name: 'cases.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: file });
  await page.getByLabel('Priority “Showstopper”').selectOption('P0');
  await expect(page.getByTestId('import-preview')).toContainText('2 steps: Open / Sign in');
  await page.getByRole('button', { name: 'Import 2 test cases' }).click();
  await expect(page.getByRole('row', { name: /Log in with a valid user/ })).toContainText('P0');
  await expect(page.getByRole('row', { name: new RegExp(`${key}-TC-002`) })).toContainText('P1');
});

test('closing a half-filled form asks first, and the text survives an expired login', async ({ page }) => {
  const email = await login(page);
  await newProject(page);
  await page.goto('/test-cases');
  await page.getByRole('button', { name: 'New test case' }).click();
  await page.getByLabel('Title').fill('Half written');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Half written');

  await page.locator('[name=expectedResult]').fill('Kept');
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'Save test case' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password\*?$/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL('/test-cases'); // back to the same page
  await page.getByRole('button', { name: 'New test case' }).click();
  await expect(page.getByText('Your unsaved text from before was put back')).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue('Half written');
  await page.getByRole('button', { name: 'Save test case' }).click();
  await expect(page.getByRole('row', { name: /Half written/ })).toBeVisible();
  await page.getByRole('button', { name: 'New test case' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('');
});

test('archive and restore a test case, and filters stay after a refresh', async ({ page }) => {
  await login(page);
  await newProject(page, ['Old test', 'Other test']);
  await page.goto('/test-cases');
  await page.getByLabel('Search').fill('Old');
  await expect(page.getByRole('row', { name: /Other test/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Search')).toHaveValue('Old');
  await expect(page.getByRole('row', { name: /Old test/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Other test/ })).toHaveCount(0);

  await page.getByRole('row', { name: /Old test/ }).getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('row', { name: /Old test/ })).toHaveCount(0);
  await page.getByLabel('Show archived test cases').check();
  await page.getByRole('row', { name: /Old test/ }).getByRole('button', { name: 'Restore' }).click();
  await page.getByLabel('Show archived test cases').uncheck();
  await expect(page.getByRole('row', { name: /Old test/ })).toBeVisible();
});

test('edit a bug, close it as a duplicate, and open it from its own link', async ({ page }) => {
  await login(page);
  const { key, base, post } = await newProject(page);
  await post(`${base}/bugs`, { title: 'Original' });
  await post(`${base}/bugs`, { title: 'Copy of it' });
  await page.goto(`/bugs/${key}-BUG-002`);
  await page.getByRole('button', { name: 'Edit bug' }).click();
  await page.getByLabel('Title').fill('Copy, better title');
  await page.getByRole('button', { name: 'Save bug' }).click();
  await expect(page.getByText(`${key}-BUG-002 — Copy, better title`)).toBeVisible();
  await page.getByRole('button', { name: 'Close without a fix…' }).click();
  await page.getByLabel('ID of the other bug').fill(`${key}-BUG-001`);
  await page.getByRole('button', { name: 'Close bug' }).click();
  await expect(page.getByRole('dialog')).toContainText('Duplicate of another bug');
  await page.getByRole('link', { name: `${key}-BUG-001` }).click();
  await expect(page.getByText(`${key}-BUG-001 — Original`)).toBeVisible();
});

test('update a saved API request, and report a bug from a failed check', async ({ page }) => {
  await login(page);
  await newProject(page);
  await page.goto('/api-testing');
  await page.getByLabel('Request URL').fill('http://localhost:4000/api/health');
  await page.getByLabel('Request name').fill('Health');
  await page.getByRole('button', { name: 'Save current request' }).click();
  await page.getByRole('tab', { name: 'Assertions' }).click();
  await page.getByRole('button', { name: 'Add assertion' }).click();
  await page.getByLabel('Expected value').fill('404');
  await page.getByRole('button', { name: 'Update “Health”' }).click();
  await expect(page.getByText('"Health" updated.')).toBeVisible(); // saved, so the reload cannot cancel it
  await page.reload();
  await page.getByRole('button', { name: /Health/ }).first().click();
  await page.getByRole('tab', { name: 'Assertions (1)' }).click();
  await expect(page.getByLabel('Expected value')).toHaveValue('404');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByTestId('response').getByRole('button', { name: 'Report bug' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('API check failed: GET /api/health');
  await expect(page.locator('[name=expectedResult]')).toHaveValue('Status is 404');
});
