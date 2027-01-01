import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('a new test case is created in the project chosen in the form, and stays out of the others', async ({ page }) => {
  await login(page);
  const H = { 'X-Requested-With': 'testpilot' };
  // Remove projects left behind by an earlier interrupted run.
  for (const p of (await (await page.request.get('/api/projects')).json()).data) {
    if (p.name.startsWith('Scope ')) await page.request.delete(`/api/projects/${p.id}`, { headers: H });
  }
  const stamp = Date.now().toString().slice(-6);
  const key = `P${stamp}`;
  const res = await page.request.post('/api/projects', { headers: { 'X-Requested-With': 'testpilot' }, data: { name: `Scope ${stamp}`, key } });
  expect(res.ok()).toBeTruthy();
  const projectId = (await res.json()).data.id;
  try {

  await page.goto('/test-cases');
  await expect(page.getByText(/Everything on this page belongs only to/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Current project' }).selectOption({ label: 'DEMO — Demo Web Shop' });
  await page.getByRole('button', { name: 'New test case' }).click();
  await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption({ label: `${key} — Scope ${stamp}` });
  await page.getByLabel('Title').fill(`Scoped case ${stamp}`);
  await page.locator('[name=expectedResult]').fill('Works');
  await page.getByRole('button', { name: 'Save test case' }).click();
  await expect(page.getByText(`Test case ${key}-TC-001 saved in ${key}`)).toBeVisible();

  await page.getByPlaceholder(/Search title/).fill(`Scoped case ${stamp}`);
  await expect(page.getByText('No test cases', { exact: false })).toBeVisible(); // not in DEMO

  await page.getByRole('combobox', { name: 'Current project' }).selectOption({ label: `${key} — Scope ${stamp}` });
  await expect(page.getByRole('cell', { name: `${key}-TC-001`, exact: true })).toBeVisible();
  } finally {
    // Remove the extra project so other tests keep DEMO as the default project.
    await page.request.delete(`/api/projects/${projectId}`, { headers: { 'X-Requested-With': 'testpilot' } });
  }
});
