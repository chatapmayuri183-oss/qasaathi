import { defineConfig, devices } from '@playwright/test';

// QA audit of the running app (npm run dev): UI, API, performance and security checks.
// Results go to qa/results/ as JSON; qa/summarize.mjs turns them into run-N.json.
export default defineConfig({
  testDir: '.',
  testMatch: /audit\.spec\.js/,
  timeout: 120_000,
  workers: 1,
  grep: process.env.QA_GREP ? new RegExp(process.env.QA_GREP) : undefined,
  repeatEach: Number(process.env.QA_REPEAT || 1),
  reporter: [['line'], ['json', { outputFile: 'results/audit-raw.json' }]],
  use: { baseURL: 'http://localhost:5173', ...devices['Desktop Chrome'] },
});
