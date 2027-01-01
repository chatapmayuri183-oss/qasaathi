// Ready-made scripts for the built-in Demo Shop (baseURL points at it).
const header = "import { test, expect } from '@playwright/test';\n\n";

export const EXAMPLES = [
  ['Login – valid credentials', `${header}test('user can log in with valid credentials', async ({ page }) => {
  await page.goto('login.html');
  await page.getByLabel('Email').fill('demo@qasaathi.local');
  await page.getByLabel('Password').fill('Demo@123');
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/dashboard/);
  await expect(page.getByRole('heading', { name: 'Welcome, Demo User' })).toBeVisible();
});
`],
  ['Login – negative cases (data-driven)', `${header}const cases = [
  { email: '', password: 'anything', message: 'Email is required' },
  { email: 'demo@qasaathi.local', password: '', message: 'Password is required' },
  { email: 'demo@qasaathi.local', password: 'wrong-password', message: 'Invalid email or password' },
  { email: 'unknown@qasaathi.local', password: 'Demo@123', message: 'Invalid email or password' },
];

for (const { email, password, message } of cases) {
  test(\`login shows "\${message}" for email "\${email || '(empty)'}"\`, async ({ page }) => {
    await page.goto('login.html');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page).toHaveURL(/login/);
  });
}
`],
  ['Registration – validation and success', `${header}test.describe('registration', () => {
  test.beforeEach(async ({ page }) => { await page.goto('register.html'); });

  test('shows every validation message for an empty form', async ({ page }) => {
    await page.getByRole('button', { name: 'Register' }).click();
    const errors = page.locator('#register-errors li');
    await expect(errors).toHaveText([
      'Name must be at least 2 characters',
      'Enter a valid email address',
      'Password must be at least 8 characters and contain a number',
      'You must accept the terms',
    ]);
  });

  test('creates an account with valid details', async ({ page }) => {
    await page.getByLabel('Full name').fill('Asha Kulkarni');
    await page.getByLabel('Email').fill('asha@example.com');
    await page.getByLabel('Password', { exact: true }).fill('Secure123');
    await page.getByLabel('Confirm password').fill('Secure123');
    await page.getByLabel('I accept the terms').check();
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByRole('status')).toHaveText('Account created successfully');
  });
});
`],
  ['Product search', `${header}test('search filters products', async ({ page }) => {
  await page.goto('products.html');
  await expect(page.getByTestId('product')).toHaveCount(6);
  await page.getByLabel('Search products').fill('mug');
  await expect(page.getByTestId('product')).toHaveCount(2);
  await expect(page.getByRole('status')).toHaveText('2 products found');
});

test('search with no match shows an empty state', async ({ page }) => {
  await page.goto('products.html');
  await page.getByLabel('Search products').fill('xyz-not-a-product');
  await expect(page.getByRole('status')).toHaveText('No products found');
});
`],
  ['Contact form – boundary values', `${header}const message = (length) => 'a'.repeat(length);

test('19 characters is too short', async ({ page }) => {
  await page.goto('contact.html');
  await page.getByLabel('Your email').fill('tester@example.com');
  await page.getByLabel(/Message/).fill(message(19));
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toHaveText('Message must be at least 20 characters');
});

test('20 characters is accepted', async ({ page }) => {
  await page.goto('contact.html');
  await page.getByLabel('Your email').fill('tester@example.com');
  await page.getByLabel(/Message/).fill(message(20));
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('status')).toContainText('Thanks!');
});
`],
  ['Navigation – header links', `${header}const pages = [['Products', 'Products · Demo Shop'], ['Contact', 'Contact · Demo Shop'], ['Register', 'Register · Demo Shop']];

for (const [link, title] of pages) {
  test(\`header link "\${link}" opens the right page\`, async ({ page }) => {
    await page.goto('index.html');
    await page.getByRole('link', { name: link }).click();
    await expect(page).toHaveTitle(title);
  });
}
`],
  ['Example – a failing test (see screenshots and traces)', `${header}test('this test fails on purpose to show failure reports', async ({ page }) => {
  await page.goto('login.html');
  await page.getByLabel('Email').fill('demo@qasaathi.local');
  await page.getByLabel('Password').fill('Demo@123');
  await page.getByRole('button', { name: 'Log in' }).click();
  // The real heading is "Welcome, Demo User", so this assertion fails.
  await expect(page.getByRole('heading', { name: 'Welcome back, Admin' })).toBeVisible({ timeout: 3000 });
});
`],
];

export const DEMO_MAP = `The Demo Shop (baseURL already points at it, use relative paths like page.goto('login.html')):
- login.html: inputs labelled "Email", "Password", checkbox "Remember me", button "Log in". Errors in role=alert: "Email is required", "Password is required", "Invalid email or password". Valid login demo@qasaathi.local / Demo@123 goes to dashboard.html with heading "Welcome, Demo User" and button "Log out".
- register.html: "Full name", "Email", "Password", "Confirm password", checkbox "I accept the terms", button "Register"; errors as list items in #register-errors (role=alert); success role=status "Account created successfully". Rules: name ≥ 2 chars, valid email, password ≥ 8 chars with a number, passwords match, terms accepted.
- products.html: search box labelled "Search products"; items have data-testid="product" (6 products: Blue mug, Red mug, Notebook, Desk lamp, Laptop stand, Water bottle); role=status shows "N products found" or "No products found".
- contact.html: "Your email", "Message (20–500 characters)", button "Send message"; role=alert errors, role=status success "Thanks! We will reply within 2 working days."
- Header links: Home, Products, Contact, Log in, Register. Page titles like "Products · Demo Shop".`;
