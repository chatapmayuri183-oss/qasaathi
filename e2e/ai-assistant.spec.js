import { test, expect } from '@playwright/test';

// The AI provider is mocked with page.route, so this test needs no API key and gives the same result every run.
// It checks the UI: sending in the right mode, showing generated cases, choosing some, and the save request.
const cases = [
  { title: 'Login with valid details', module: 'Login', type: 'POSITIVE', priority: 'P0', preconditions: '', steps: ['Open login', 'Submit valid details'], testData: '', expectedResult: 'Dashboard opens' },
  { title: 'Login with wrong password', module: 'Login', type: 'NEGATIVE', priority: 'P1', preconditions: '', steps: ['Open login', 'Submit wrong password'], testData: '', expectedResult: 'Error shown' },
];

test('generate test cases, untick one, save the rest', async ({ page }) => {
  let sent, saveBody;
  await page.route('**/api/ai/status', (route) => route.fulfill({ json: { success: true, data: { configured: true, provider: 'groq', label: 'Groq', model: 'test-model' } } }));
  await page.route('**/ai/sessions/*/messages', async (route) => {
    sent = route.request().postDataJSON();
    const now = new Date().toISOString();
    await route.fulfill({ status: 201, json: { success: true, data: {
      userMessage: { id: 'u1', sessionId: 's', role: 'user', mode: sent.mode, content: sent.content, createdAt: now },
      assistantMessage: { id: 'a1', sessionId: 's', role: 'assistant', mode: sent.mode, content: 'Generated **2 test cases**.', createdAt: now,
        meta: { provider: 'groq', model: 'test-model', usage: { input: 10, output: 20 }, testCases: cases } },
    } } });
  });
  await page.route('**/ai/sessions/*/messages/a1/save', async (route) => {
    saveBody = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { success: true, data: { savedCodes: ['DEMO-TC-101'], savedIndexes: [1] } } });
  });

  await page.goto('/login');
  await page.getByLabel('Email').fill('qa@testpilot.local');
  await page.getByLabel(/^Password\*?$/).fill(process.env.SEED_PASSWORD || 'Demo@12345');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'AI QA Assistant', exact: true }).click();

  await page.getByRole('radio', { name: 'Generate test cases' }).click();
  await page.getByLabel('Message').fill('Login page with email and password');
  await page.getByRole('button', { name: 'Send' }).click();

  await expect(page.getByTestId('ai-answer')).toContainText('Login with wrong password');
  expect(sent).toEqual({ content: 'Login page with email and password', mode: 'testcases', useProjectData: true });

  await page.getByLabel('Select Login with valid details').uncheck();
  await page.getByRole('button', { name: 'Save 1 selected to Test Cases' }).click();
  await expect(page.getByText('Saved as DEMO-TC-101')).toBeVisible();
  expect(saveBody.indexes).toEqual([1]);

  // Copy only the test cases: the saved one now carries its real ID.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: /Copy only the test cases/ }).click();
  await expect(page.getByRole('button', { name: /Copy only the test cases/ })).toContainText('Copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('[DEMO-TC-101] Login with wrong password');
  expect(copied).toContain('Expected result: Dashboard opens');

  // Each download format produces a file with the right extension.
  for (const [item, ext] of [['Excel (.xlsx)', 'xlsx'], ['Word (.docx)', 'docx'], ['CSV (TestPilot import format)', 'csv'], ['Text (.txt)', 'txt']]) {
    await page.getByRole('button', { name: 'Download as a file' }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: item }).click()]);
    expect(file.suggestedFilename()).toMatch(new RegExp(`^demo-test-cases-\\d{4}-\\d{2}-\\d{2}\\.${ext}$`));
    if (process.env.SAVE_DOWNLOADS) await file.saveAs(`${process.env.SAVE_DOWNLOADS}/cases.${ext}`);
  }
});

test('without an AI provider, a normal user reads a plain message and no setup steps', async ({ page }) => {
  await page.route('**/api/ai/status', (route) => route.fulfill({ json: { success: true, data: { configured: false, reason: 'AI_PROVIDER is not set in backend/.env' } } }));
  await page.goto('/login');
  await page.getByLabel('Email').fill('qa@testpilot.local');
  await page.getByLabel(/^Password\*?$/).fill(process.env.SEED_PASSWORD || 'Demo@12345');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'AI QA Assistant', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not set up yet');
  await expect(page.getByRole('alert')).not.toContainText(/AI_PROVIDER|\.env/);
  await page.getByLabel('Message').fill('hello');
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
});
