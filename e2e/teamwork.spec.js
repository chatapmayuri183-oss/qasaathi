import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'qasaathi' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function start(page, titles = []) {
  await page.goto('/login');
  const n = Date.now();
  const post = async (url, data) => (await (await page.request.post(url, { headers: H, data })).json()).data;
  await post('/api/auth/register', { name: 'Asha Tester', email: `e2e-${n}@qasaathi.local`, password: PASSWORD });
  if (!titles.length) return { post };
  const key = `W${n.toString(36).slice(-6)}`.toUpperCase();
  const project = await post('/api/projects', { name: `Work ${key}`, key });
  const base = `/api/projects/${project.id}`;
  for (const title of titles) await post(`${base}/testcases`, { title, steps: ['Open'], expectedResult: 'Works' });
  return { post, key, base };
}

test('steps with their own expected result, and a screenshot on the result that follows the bug', async ({ page }) => {
  const { key } = await start(page, ['First']);
  await page.goto('/test-cases');
  await page.getByRole('button', { name: 'New test case' }).click();
  await page.getByLabel('Title').fill('Two steps');
  await page.getByLabel('Step 1', { exact: true }).fill('Add an item');
  await page.getByLabel('Expected result of step 1').fill('Cart shows 1');
  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByLabel('Step 2', { exact: true }).fill('Pay');
  await page.locator('[name=expectedResult]').fill('Order placed');
  await page.getByRole('button', { name: 'Save test case' }).click();
  await page.getByRole('row', { name: /Two steps/ }).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('dialog')).toContainText('Expected: Cart shows 1');
  await page.getByLabel('Add screenshots').setInputFiles({ name: 'cart.png', mimeType: 'image/png', buffer: PNG });
  await page.getByLabel(/Actual result/).fill('Cart is empty');
  await page.getByRole('button', { name: 'Mark Failed' }).click();
  await page.getByRole('button', { name: 'Report bug from this failure' }).click();
  await page.getByRole('button', { name: 'Submit bug' }).click();
  await page.getByRole('button', { name: new RegExp(`${key}-TC-002 failed`) }).click();
  await expect(page.getByTestId('attachments').getByRole('img', { name: 'cart.png' })).toBeVisible();
});

test('suites and bulk actions: make a suite, move test cases, and start a run from the selection', async ({ page }) => {
  await start(page, ['Login', 'Search', 'Pay']);
  await page.goto('/test-cases');
  await page.getByRole('button', { name: 'New suite' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Smoke');
  await page.getByRole('button', { name: 'Save suite' }).click();
  for (const t of ['Login', 'Pay']) await page.getByRole('row', { name: new RegExp(t) }).getByRole('checkbox').check();
  await page.getByLabel('Move to suite…').selectOption({ label: 'Smoke' });
  await page.getByRole('region', { name: 'Suites' }).getByRole('button', { name: /^Smoke/ }).click();
  await expect(page.getByRole('row')).toHaveCount(3); // header and two
  await page.getByLabel('Select all on this page').check();
  await page.getByLabel('Run…').selectOption('new');
  await expect(page.getByText('2 test cases will be in this run')).toBeVisible();
});

test('a filter chosen while a bulk action is still saving stays on the list', async ({ page }) => {
  await start(page, ['Login', 'Search', 'Pay']);
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route('**/testcases/bulk', async (r) => { await held; await r.continue(); });
  await page.goto('/test-cases');
  await page.getByRole('row', { name: /Login/ }).getByRole('checkbox').check();
  await page.getByLabel('Priority…').selectOption({ index: 1 });
  await page.getByLabel('Search', { exact: true }).fill('Pay');
  await expect(page.getByRole('row')).toHaveCount(2); // header and one
  const saved = page.waitForResponse('**/testcases/bulk');
  const reloaded = page.waitForResponse((r) => r.request().method() === 'GET' && /\/testcases\?.*sort=/.test(r.url()));
  release();
  await saved;
  expect(new URL((await reloaded).url()).searchParams.get('search')).toBe('Pay');
  await expect(page.getByRole('row')).toHaveCount(2);
});

test('the first steps guide stays when every step is done', async ({ page }) => {
  await start(page, ['One']);
  await page.route('**/api/dashboard/guide', (r) => r.fulfill({ json: { success: true, data: { project: true, cases: true, run: true, result: true, bug: true, team: true } } }));
  await page.goto('/');
  const guide = page.getByRole('region', { name: 'First steps' });
  await expect(guide).toContainText('all done');
  await expect(guide.getByRole('link', { name: 'Start a test run' })).toBeVisible(); // still a way into each step
});

test('the top search finds a bug by its words and opens it; the first steps guide can be hidden and shown again', async ({ page }) => {
  const { key, base, post } = await start(page, ['One']);
  await post(`${base}/bugs`, { title: 'Basket loses items' });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'First steps' })).toContainText('of 6 done');
  await page.getByRole('button', { name: 'Hide this guide' }).click();
  await expect(page.getByRole('region', { name: 'First steps' })).toHaveCount(0);
  await page.reload(); // the choice is saved with the account
  await page.getByRole('button', { name: 'Show first steps' }).click();
  await expect(page.getByRole('region', { name: 'First steps' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /Find anything/ }).fill('basket');
  await page.getByRole('option', { name: /Basket loses items/ }).click();
  await expect(page).toHaveURL(`/bugs/${key}-BUG-001`);
  await page.getByLabel('Comment', { exact: true }).fill('Please check @ash');
  await page.getByRole('listbox').getByRole('option', { name: 'Asha Tester' }).click();
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Comments and history' })).toContainText('@Asha Tester');
});

test('sample project, release readiness, and a read-only link that works without an account', async ({ page, browser }) => {
  await start(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Try with a sample project' }).click();
  await page.getByRole('link', { name: 'Release 1.0', exact: true }).click();
  await expect(page.getByTestId('verdict')).toContainText('Not safe to ship yet');
  await page.getByRole('button', { name: 'Decide' }).click();
  await page.getByLabel('Decision').selectOption('NO_GO');
  await page.getByLabel(/Reason/).fill('Account lock is broken');
  await page.getByRole('button', { name: 'Save decision' }).click();
  await page.getByRole('button', { name: 'Share' }).click();
  await page.getByRole('button', { name: 'Create a read-only link' }).click();
  const link = await page.getByLabel('Read-only link').inputValue();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByTestId('verdict')).toContainText('Account lock is broken');
  await expect(guest.getByRole('main')).not.toContainText('Asha');
  await expect(guest.getByRole('button')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'My work' })).toContainText('1 of 1 left');
  await expect(page.getByRole('region', { name: 'Release progress' })).toContainText('Not safe to ship yet');
});

test('the dashboard says if a project is safe to ship before it has a release, and leads to its first release', async ({ page }) => {
  const { key, base, post } = await start(page, ['Pays by card']);
  const answer = page.getByTestId('ship-answer');
  await page.goto('/');
  await expect(answer).toContainText('Testing has not started');
  const [tc] = (await (await page.request.get(`${base}/testcases`)).json()).data.items;
  await post(`${base}/testcases/${tc.id}/execute`, { status: 'PASSED' });
  await post(`${base}/bugs`, { title: 'Card number in the log', severity: 'CRITICAL' });
  await page.reload();
  await expect(answer).toContainText('Not safe to ship yet');
  await expect(answer).toContainText('1 of 1 run, 100% passed');
  await answer.getByRole('link', { name: /Serious bugs closed/ }).click();
  await expect(page.getByRole('row', { name: new RegExp(`${key}-BUG-001`) })).toBeVisible();
  await page.goto('/test-runs'); // a project without runs shows the ways to test
  await expect(page.getByRole('region', { name: 'Ways to test' }).getByRole('link', { name: /Explore without test cases/ })).toBeVisible();
  await page.goto('/');
  await answer.getByRole('link', { name: 'Test a release' }).click();
  await page.locator('[name=name]').fill('First round');
  await page.getByLabel('New release name').fill('1.0');
  await page.getByRole('button', { name: 'Start test run' }).click();
  await expect(page.getByRole('heading', { name: 'First round' })).toBeVisible();
});

test('a requirement can link a test case beyond the first 100, and opens by its own link', async ({ page }) => {
  const { key, base, post } = await start(page, Array.from({ length: 101 }, (_, i) => `Case number ${i + 1}`));
  await post(`${base}/requirements`, { title: 'Guests can pay' });
  await page.goto('/requirements');
  await page.getByRole('row', { name: /Guests can pay/ }).getByRole('button', { name: /Link tests/ }).click();
  await page.getByRole('dialog').getByRole('textbox').first().fill('number 101');
  await page.getByRole('dialog').getByRole('checkbox', { name: `Link ${key}-TC-101` }).check();
  await page.getByRole('dialog').getByRole('button', { name: /Save/ }).click();
  await page.goto(`/requirements/${key}-REQ-001`);
  await expect(page.getByRole('dialog')).toContainText(`${key}-TC-101`);
});
