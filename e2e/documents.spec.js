import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

const SPEC = `# Checkout\n\nGuests can check out without an account. Orders over 5000 rupees need OTP confirmation.\n\n# Returns\n\nItems can be returned within 30 days of delivery.`;

test('upload a spec, search it, and ask about it with citations', async ({ page }) => {
  const name = `checkout-spec-${Date.now()}.md`;
  await login(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Documents', exact: true }).click();
  await page.getByLabel('Upload documents').setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(SPEC) });
  const row = page.getByRole('row', { name: new RegExp(name) });
  await expect(row).toContainText('Ready');

  await row.getByRole('button', { name: 'View' }).click();
  await expect(page.getByText('Passage 1 · Checkout')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByLabel('Search documents').fill('return within days');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByTestId('search-results').getByRole('listitem').first()).toContainText('Items can be returned within 30 days');

  let sent;
  await page.route('**/ai/sessions/*/messages', async (route) => {
    sent = route.request().postDataJSON();
    const now = new Date().toISOString();
    await route.fulfill({ status: 201, json: { success: true, data: {
      userMessage: { id: 'u', sessionId: 's', role: 'user', mode: 'documents', content: sent.content, createdAt: now },
      assistantMessage: { id: 'a', sessionId: 's', role: 'assistant', mode: 'documents', content: 'Returns are accepted within 30 days [1].', createdAt: now,
        meta: { sources: [{ n: 1, documentName: name, heading: 'Returns', page: null, excerpt: 'Items can be returned within 30 days of delivery.' }], retrieval: 'keyword' } },
    } } });
  });
  await page.route('**/api/ai/status', (route) => route.fulfill({ json: { success: true, data: { configured: true, provider: 'groq', label: 'Groq', model: 'm' } } }));
  await row.getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: 'Ask about it' }).click();
  await expect(page.getByRole('radio', { name: 'Ask your documents' })).toHaveAttribute('aria-checked', 'true');
  await page.getByLabel('Message').fill('How long do customers have to return items?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('sources')).toContainText(`[1] ${name}, Returns`);
  expect(sent.mode).toBe('documents');
  expect(sent.documentIds).toHaveLength(1);
});
