import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a0f60000000049454e44ae426082', 'hex');

test('report a bug with a screenshot, then add a log file', async ({ page }) => {
  const title = `Layout broken ${Date.now()}`;
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Bug Management', exact: true }).click();
  await page.getByRole('button', { name: 'Report bug' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel(/Attachments \(screenshots/).setInputFiles({ name: 'screen.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Submit bug' }).click();
  await page.getByRole('button', { name: title }).click();
  await expect(page.getByTestId('attachments')).toContainText('screen.png');
  await expect(page.getByRole('img', { name: 'screen.png' })).toHaveJSProperty('naturalWidth', 1);
  await page.getByLabel('Attach files').setInputFiles({ name: 'console.log', mimeType: 'text/plain', buffer: Buffer.from('TypeError: x is undefined') });
  await expect(page.getByTestId('attachments')).toContainText('console.log');
  await expect(page.getByRole('heading', { name: 'Attachments (2)' })).toBeVisible();
});
