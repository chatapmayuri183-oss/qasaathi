import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers.js';

const H = { 'X-Requested-With': 'testpilot' };
async function start(page) {
  await page.goto('/login');
  const n = Date.now();
  const email = `sec-${n}@testpilot.local`;
  const post = async (url, data) => (await (await page.request.post(url, { headers: H, data })).json()).data;
  await post('/api/auth/register', { name: 'Asha Lead', email, password: PASSWORD });
  const key = `Z${n.toString(36).slice(-6)}`.toUpperCase();
  const project = await post('/api/projects', { name: `Secure ${key}`, key });
  await post(`/api/projects/${project.id}/testcases`, { title: 'Shop opens', expectedResult: 'It opens' });
  return { email, key };
}
/** What an authenticator app shows for this key. */
function phone(secret, step = 0) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const h = crypto.createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('a schedule starts a test run, and the activity log shows it', async ({ page }) => {
  const { key } = await start(page);
  await page.goto('/test-runs');
  await page.getByRole('link', { name: 'Schedules' }).click();
  await page.getByRole('button', { name: 'New schedule' }).click();
  await page.locator('[name=name]').fill('Morning smoke');
  await page.getByRole('checkbox', { name: 'Sat' }).check();
  await page.locator('[name=time]').fill('07:15');
  await page.getByRole('button', { name: 'Save schedule' }).click();
  const card = page.getByRole('article');
  await expect(card).toContainText('Mon, Tue, Wed, Thu, Fri, Sat at 07:15');
  await card.getByRole('button', { name: 'Run now' }).click();
  await expect(card).toContainText(`${key}-RUN-001 is ready with 1 tests`);
  await card.getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: 'Pause' }).click();
  await expect(card).toContainText('Paused');

  await page.goto('/projects');
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('link', { name: 'Open activity log' }).click();
  await expect(page.getByRole('row', { name: /Added the schedule "Morning smoke"/ })).toContainText('Asha Lead');
  await page.getByLabel('Search', { exact: true }).fill('RUN-001');
  await expect(page.getByRole('row')).toHaveCount(2); // header and one line
});

test('two-step login: switch it on, log in with the phone, then with a recovery code', async ({ page, browser }) => {
  const { email } = await start(page);
  await page.goto('/settings');
  const box = page.getByRole('region', { name: 'Two-step login' });
  await box.getByRole('button', { name: 'Set up two-step login' }).click();
  await box.locator('[name=password]').fill(PASSWORD);
  await box.getByRole('button', { name: 'Continue' }).click();
  await expect(box.getByRole('img', { name: /QR code/ })).toBeVisible();
  const secret = await box.getByTestId('secret').textContent();
  await box.locator('[name=code]').fill(phone(secret, -1));
  await box.getByRole('button', { name: 'Switch on' }).click();
  const code = await box.getByTestId('recovery-codes').getByRole('listitem').first().textContent();
  await box.getByRole('button', { name: 'I saved them' }).click();
  await expect(box.getByText('On', { exact: true })).toBeVisible();

  for (const answer of [phone(secret), code]) {
    const other = await (await browser.newContext()).newPage();
    await other.goto('/login');
    await other.locator('[name=email]').fill(email);
    await other.locator('[name=password]').fill(PASSWORD);
    await other.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(other.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
    await other.locator('[name=code]').fill('111111');
    await other.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(other.getByRole('alert')).toContainText('This code is not right');
    await other.locator('[name=code]').fill(answer);
    await other.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(other.getByRole('region', { name: 'My work' })).toBeVisible();
    await other.context().close();
  }
});
