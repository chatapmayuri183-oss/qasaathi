// Business risk and "Test first", the environments of a project, progress of a release, leakage, and which project the numbers belong to.
import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
let key; let id;
const post = async (page, path, data) => (await (await page.request.post(`/api/projects${path}`, { headers: H, data })).json()).data;

test.beforeEach(async ({ page }) => {
  await login(page);
  key = `R${Date.now().toString().slice(-6)}`;
  id = (await post(page, '', { name: `Risk ${key}`, key })).id;
});
test.afterEach(async ({ page }) => { await page.request.delete(`/api/projects/${id}`, { headers: H }); });

test('the side menu has a group for specialised testing', async ({ page }) => {
  const group = page.getByRole('navigation').locator('div', { has: page.getByText('Specialised testing', { exact: true }) }).last();
  await expect(group.getByRole('link')).toHaveText(['API Testing', 'Automation Lab', 'Performance Testing', 'Security Testing']);
});

test('the dashboard says which project its numbers belong to, and follows the chosen one', async ({ page }) => {
  await post(page, `/${id}/testcases`, { title: 'Only one here', steps: ['Go'], expectedResult: 'ok' });
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Is it safe to ship?' }).selectOption(id);
  await expect(page.getByTestId('numbers-of')).toHaveText(`Numbers for Risk ${key}`);
  await expect(page.getByTestId('stat-Test cases')).toContainText('1');
  await expect(page.getByTestId('stat-Not run')).toContainText('1');
  await page.getByRole('radio', { name: 'All my projects' }).click();
  await expect(page.getByTestId('numbers-of')).toContainText('projects together');
  await expect(page.getByTestId('stat-Test cases').locator('.kpi')).not.toHaveText('1');
});

test('a requirement with a high business risk is tested first, in an environment from the list', async ({ page }) => {
  await page.goto('/requirements');
  await page.getByRole('combobox', { name: 'Current project' }).selectOption(id);
  await post(page, `/${id}/requirements`, { title: 'Change the colours', risk: 'LOW' });
  await page.getByRole('button', { name: 'New requirement' }).click();
  await page.getByLabel('Title').fill('Pay by card');
  await page.getByLabel(/Business risk/).selectOption('HIGH');
  await page.getByRole('button', { name: 'Save requirement' }).click();
  await expect(page.getByRole('row', { name: /Pay by card/ })).toContainText('High');
  await post(page, `/${id}/testcases`, { title: 'Card is charged once', steps: ['Pay'], expectedResult: 'ok', requirementRef: `${key}-REQ-002` });
  await page.request.patch(`/api/projects/${id}`, { headers: H, data: { environments: 'QA, UAT' } });
  await page.reload();
  await page.getByRole('tab', { name: 'Test first' }).click();
  const rows = page.getByRole('region', { name: 'Test first' }).getByRole('listitem');
  await expect(rows.first()).toContainText('Pay by card');
  await expect(rows.first()).toContainText('not tested yet');
  await page.getByRole('button', { name: 'Run the high risk tests' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('1 test case will be in this run.')).toBeVisible();
  await expect(dialog.getByLabel('Environment').locator('option')).toHaveText(['QA', 'UAT']);
  await dialog.getByLabel('Environment').selectOption('UAT');
  await dialog.getByRole('button', { name: 'Start test run' }).click();
  await expect(page.getByText('UAT', { exact: false }).first()).toBeVisible();
});

test('a release shows its progress and why it is held back, and Reports show defect leakage', async ({ page }) => {
  const sample = await post(page, '/sample', {});
  try {
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Is it safe to ship?' }).selectOption(sample.id);
    await expect(page.getByRole('list', { name: 'What keeps it back' })).toContainText('Needed: every test has a result. Now: 86% (6 of 7)');
    await page.getByRole('link', { name: /See release 1.0/ }).click();
    const progress = page.getByRole('region', { name: 'Progress day by day' });
    await expect(progress).toContainText('1 test is left. To finish by');
    await expect(progress.locator('.recharts-bar-rectangle').first()).toBeVisible();
    await post(page, `/${sample.id}/bugs`, { title: 'Customer paid twice', foundBy: 'CUSTOMER' });
    await page.goto('/reports');
    await expect(page.getByTestId('kpi-Defect leakage')).toContainText('50%');
    await expect(page.getByRole('heading', { name: 'By environment' })).toBeVisible();
  } finally { await page.request.delete(`/api/projects/${sample.id}`, { headers: H }); }
});

test('a project keeps its own list of environments', async ({ page }) => {
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByLabel(/Environments where you test/)).toHaveValue('Dev, QA, Staging, Production');
});
