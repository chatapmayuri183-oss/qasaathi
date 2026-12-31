import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
async function start(page) {
  await page.goto('/login');
  const n = Date.now();
  const post = async (url, data) => { const res = await page.request.post(url, { headers: H, data }); const body = await res.json(); expect(res.ok(), body.message).toBeTruthy(); return body.data; };
  await post('/api/auth/register', { name: 'Pria Lead', email: `e2e-pp-${n}@testpilot.local`, password: PASSWORD });
  const code = n.toString(36).slice(-5).toUpperCase();
  const make = async (key, name) => ({ key, name, base: `/api/projects/${(await post('/api/projects', { name, key })).id}` });
  return { post, one: await make(`A${code}`, `Shop ${code}`), two: await make(`B${code}`, `Bank ${code}`) };
}

// Regression: Open only marked the project as chosen, so nothing seemed to happen.
test('Open on the dashboard shows everything in that project, and each part leads on', async ({ page }) => {
  const { post, one, two } = await start(page);
  const req = await post(`${one.base}/requirements`, { title: 'Guest checkout' });
  const tc = await post(`${one.base}/testcases`, { title: 'Pay as a guest', expectedResult: 'Paid', requirementRef: req.code });
  await post(`${one.base}/testcases/${tc.id}/execute`, { status: 'FAILED', actualResult: 'Error' });
  await post(`${one.base}/bugs`, { title: 'Guest cannot pay', severity: 'HIGH', priority: 'P1' });
  await post(`${one.base}/releases`, { name: '2.4' });
  await post(`${two.base}/testcases`, { title: 'Only in the bank', expectedResult: 'x' });

  await page.goto('/');
  const card = page.getByRole('article', { name: one.name });
  await expect(card).toContainText('1 failed');
  await card.getByRole('link', { name: `Open ${one.name}` }).click();
  await expect(page).toHaveURL(`/projects/${one.key}`);
  await expect(page.getByRole('heading', { name: one.name, level: 1 })).toBeVisible();
  await expect(page.locator('aside').getByRole('link', { name: `Current project: ${one.name}` })).toHaveAttribute('aria-current', 'page');
  const part = (name) => page.getByRole('region', { name, exact: true });
  await expect(part('Requirements')).toContainText('Failing');
  await expect(part('Test cases')).toContainText('Pay as a guest');
  await expect(part('Open bugs')).toContainText('Guest cannot pay');
  await expect(part('Releases')).toContainText('Release 2.4');
  for (const name of ['Test runs', 'Documents', 'My AI questions', 'API collections', 'Automation scripts', 'Performance tests', 'Exploratory sessions', 'Schedules', 'Test data sets']) await expect(part('Nothing here yet')).toContainText(name);
  await expect(part('Members')).toContainText('Pria Lead');
  await expect(page.getByText('Only in the bank')).toHaveCount(0);

  await part('Test cases').getByRole('link', { name: 'See all test cases' }).click();
  await expect(page.getByRole('cell', { name: 'Pay as a guest' })).toBeVisible();
  await page.goBack();
  await part('Requirements').getByRole('link', { name: 'Add' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  // Switching keeps you on the project page, now of the other project.
  await page.goto(`/projects/${one.key}`);
  await page.getByRole('combobox', { name: 'Current project' }).selectOption({ label: `${two.key} — ${two.name}` });
  await expect(page).toHaveURL(`/projects/${two.key}`);
  await expect(part('Test cases')).toContainText('Only in the bank');
  await expect(page.getByText('Pay as a guest')).toHaveCount(0);
});

test('releases have their own page in the menu; a conversation opens from the project page', async ({ page }) => {
  const { one } = await start(page);
  await page.goto(`/projects/${one.key}`);
  await page.locator('aside').getByRole('link', { name: 'Releases' }).click();
  await page.getByRole('button', { name: 'Add release' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('3.0');
  await page.getByRole('dialog').getByRole('button', { name: 'Add release' }).click();
  await page.getByRole('link', { name: 'Release 3.0' }).click();
  await expect(page.getByRole('heading', { name: 'Release 3.0' })).toBeVisible();

  const chat = { id: 'chat1', title: 'What should I test first?', updatedAt: '2026-12-31T10:00:00Z' };
  await page.route('**/overview', async (r) => { const res = await r.fetch(); const body = await res.json(); body.data.conversations = { total: 1, items: [chat] }; await r.fulfill({ response: res, json: body }); });
  await page.route('**/ai/sessions/chat1', (r) => r.fulfill({ json: { success: true, data: { ...chat, messages: [{ id: 'm1', role: 'user', content: 'What should I test first, please?', createdAt: chat.updatedAt }] } } }));
  await page.goto(`/projects/${one.key}`);
  await page.getByRole('link', { name: chat.title }).click();
  await expect(page.getByText('What should I test first, please?')).toBeVisible();
});
