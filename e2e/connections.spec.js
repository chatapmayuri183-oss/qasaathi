import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
async function start(page, titles) {
  await page.goto('/login');
  const n = Date.now();
  const post = async (url, data) => (await (await page.request.post(url, { headers: H, data })).json()).data;
  await post('/api/auth/register', { name: 'Lena Lead', email: `e2e-${n}@testpilot.local`, password: PASSWORD });
  const key = `C${n.toString(36).slice(-6)}`.toUpperCase();
  const project = await post('/api/projects', { name: `Connect ${key}`, key });
  const base = `/api/projects/${project.id}`;
  for (const title of titles) await post(`${base}/testcases`, { title, steps: ['Open'], expectedResult: 'Works' });
  return { post, key, base, n };
}

test('invite someone by email: they open the link, create an account, join as a developer and see only what they may do', async ({ page, browser }) => {
  const { key, n } = await start(page, ['Login works']);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Manage' }).click();
  const team = page.getByRole('region', { name: 'Members' });
  await team.getByLabel('Email').fill(`e2e-dev-${n}@testpilot.local`);
  await team.locator('[name=role]').selectOption('DEVELOPER');
  await team.getByRole('button', { name: 'Add or invite' }).click();
  const link = new URL(await team.getByLabel('Invitation link').inputValue()).pathname;
  const dev = await (await browser.newContext()).newPage();
  await dev.goto(link);
  await dev.getByRole('button', { name: 'Create your account' }).click();
  await expect(dev.getByLabel('Email')).toHaveValue(`e2e-dev-${n}@testpilot.local`);
  await dev.getByLabel('Name').fill('Deva Developer');
  await dev.locator('[name=password]').fill(PASSWORD);
  await dev.getByRole('button', { name: 'Register' }).click();
  await dev.getByRole('button', { name: 'Join the project' }).click();
  await expect(dev).not.toHaveURL(/invite/); // joined, before going on
  await dev.goto('/test-cases');
  await expect(dev.getByRole('row', { name: new RegExp(`${key}-TC-001`) })).toBeVisible();
  await expect(dev.getByRole('button', { name: 'New test case' })).toHaveCount(0);
  await dev.goto('/bugs');
  await expect(dev.getByRole('button', { name: 'Report bug' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Manage' }).click();
  await team.getByLabel('Role of Deva Developer').selectOption('TESTER');
  await expect(page.getByText('Deva Developer is now a tester')).toBeVisible();
  await dev.goto('/test-cases');
  await expect(dev.getByRole('button', { name: 'New test case' })).toBeVisible();
});

test('import a JUnit report: match by ID, choose a test case by hand, and open the finished run', async ({ page }) => {
  const { key } = await start(page, ['Login works', 'Pays by card']);
  await page.goto('/test-runs');
  await page.getByRole('button', { name: 'Import automated results' }).click();
  const xml = `<testsuites><testsuite name="web"><testcase classname="login" name="${key}-TC-001 login"/><testcase classname="pay" name="card payment"><failure message="Declined"/></testcase></testsuite></testsuites>`;
  await page.getByLabel(/JUnit report/).setInputFiles({ name: 'results.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('status')).toContainText('1 test has no test case yet');
  await page.getByLabel('Test case for card payment').fill('Pays');
  await page.getByRole('button', { name: new RegExp(`${key}-TC-002`) }).click();
  await page.getByLabel('Build or version').fill('88');
  await page.getByRole('button', { name: 'Save results' }).click();
  await expect(page).toHaveURL(`/test-runs/${key}-RUN-001`);
  await expect(page.getByRole('heading', { name: /build 88/ })).toBeVisible();
  await page.goto(`/test-cases/${key}-TC-002`);
  await expect(page.getByRole('dialog')).toContainText('Automated');
  await page.goto('/test-runs');
  await page.getByRole('button', { name: 'Import automated results' }).click();
  await page.getByRole('tab', { name: /From CI/ }).click();
  await page.getByLabel('Token name').fill('GitHub');
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.getByLabel('New token')).toHaveValue(/^plim_/);
  await expect(page.getByTestId('ci-step')).toContainText('/api/ci/junit?build=');
});

test('an API request that belongs to a test case passes it when its collection runs', async ({ page }) => {
  const { key } = await start(page, ['API is up']);
  await page.goto('/api-testing');
  await page.getByLabel('Request URL').fill('http://localhost:4000/api/health');
  await page.getByLabel('Counts for test case').fill('API');
  await page.getByRole('button', { name: new RegExp(`${key}-TC-001`) }).click();
  await page.getByLabel('Request name').fill('Health');
  await page.getByRole('button', { name: 'Save current request' }).click();
  await page.getByRole('button', { name: 'Run collection General' }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText(`${key}-TC-001 passed`);
});

test('Jira: a clear message when the details are wrong, and a bug sent to Jira shows its issue', async ({ page }) => {
  const { key, base, post } = await start(page, []);
  await post(`${base}/bugs`, { title: 'Pay is broken' });
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('button', { name: 'Connect to Jira' }).click();
  await page.getByLabel('Jira address').fill('http://example.com');
  await page.getByLabel('Jira project key').fill('SHOP');
  await page.getByLabel('Email of the Jira account').fill('qa@example.com');
  await page.locator('[name=token]').fill('nothing');
  await page.getByRole('button', { name: 'Check and save' }).click();
  await expect(page.getByText('must start with https://')).toBeVisible();
  // Jira itself is replaced by fixed answers here; the server tests cover the real conversation with it.
  const bug = (await (await page.request.get(`${base}/bugs/${key}-BUG-001`)).json()).data;
  let sent = false;
  const issue = { jiraKey: 'SHOP-7', jiraUrl: 'https://team.atlassian.net/browse/SHOP-7', jiraStatus: 'To Do', jiraCheckedAt: new Date().toISOString() };
  await page.route(`**${base}/jira`, (r) => r.fulfill({ json: { success: true, data: { connected: true, projectKey: 'SHOP' } } }));
  await page.route(`**${base}/bugs/${key}-BUG-001/jira`, (r) => { sent = true; return r.fulfill({ json: { success: true, data: {} } }); });
  await page.route(`**${base}/bugs/${key}-BUG-001`, (r) => r.fulfill({ json: { success: true, data: { ...bug, ...(sent && issue) } } }));
  await page.goto(`/bugs/${key}-BUG-001`);
  await page.getByRole('button', { name: 'Create issue in Jira' }).click();
  await expect(page.getByRole('link', { name: 'SHOP-7' })).toHaveAttribute('href', issue.jiraUrl);
});
