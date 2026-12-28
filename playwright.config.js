import { defineConfig, devices } from '@playwright/test';

// The dev server started for the tests must not open a Chrome window.
process.env.VITE_NO_OPEN = '1';

// Needs the database running and seeded: npm run db, then npm run db:setup.
export default defineConfig({
  testDir: './e2e',
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:5173', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 60_000 },
});
