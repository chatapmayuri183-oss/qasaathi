import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('forgot password gives the same message for any email', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill('nobody@example.com');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('If that email is registered');
});

test('admin reset link lets a user choose a new password', async ({ page, context }) => {
  // The admin creates a link for a fresh user (the dialog shows the link).
  const email = `reset-${Date.now()}@example.com`;
  await page.request.post('/api/auth/register', { headers: { 'X-Requested-With': 'testpilot' }, data: { name: 'Reset User', email, password: 'Start123x' } });
  await context.clearCookies();
  await login(page, 'admin@testpilot.local');
  await page.getByRole('navigation').getByRole('link', { name: 'User Management', exact: true }).click();
  let link;
  page.once('dialog', async (d) => { link = d.defaultValue(); await d.dismiss(); });
  await page.getByRole('row', { name: new RegExp(email) }).getByRole('button', { name: 'Reset link' }).click();
  await expect.poll(() => link).toMatch(/reset-password\?token=/);

  await context.clearCookies();
  await page.goto(new URL(link).pathname + new URL(link).search);
  await page.getByLabel(/New password/).fill('Changed123x');
  await page.getByLabel('Repeat the new password').fill('Changed123x');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('status')).toContainText('Your password was changed');
  await page.getByRole('link', { name: 'Log in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password\*?$/).fill('Changed123x');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
});

test('notification bell shows a bug assigned by someone else', async ({ page, context }) => {
  await login(page, 'admin@testpilot.local');
  const projects = await (await page.request.get('/api/projects')).json();
  const demo = projects.data.find((p) => p.key === 'DEMO');
  const users = await (await page.request.get('/api/auth/users')).json();
  const qa = users.data.find((u) => u.email === 'qa@testpilot.local');
  const title = `Assigned to QA ${Date.now()}`;
  await page.request.post(`/api/projects/${demo.id}/bugs`, { headers: { 'X-Requested-With': 'testpilot' }, data: { title, assigneeId: qa.id } });
  await context.clearCookies();
  await login(page, 'qa@testpilot.local');
  await expect(page.getByTestId('unread-count')).toBeVisible();
  await page.getByRole('button', { name: /Notifications/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toContainText(title);
});
