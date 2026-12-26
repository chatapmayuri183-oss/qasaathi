// Runs the integration tests against a separate database so your data is never touched.
import { execSync } from 'node:child_process';
import 'dotenv/config';

const url = new URL(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);
if (!process.env.TEST_DATABASE_URL) url.pathname = '/testpilot_test';
if (!url.pathname.endsWith('_test')) throw new Error('Test database name must end with _test (it gets wiped)');

const env = { ...process.env, DATABASE_URL: url.href, NODE_ENV: 'test',
  JWT_SECRET: 'test-only-secret-test-only-secret-1234', API_ALLOWED_PRIVATE_HOSTS: '',
  // AI tests use a fake provider; never your real keys.
  AI_PROVIDER: '', AI_FALLBACK_PROVIDER: '', GROQ_API_KEY: '', GEMINI_API_KEY: '', EMBEDDINGS_PROVIDER: '', AUTOMATION_ENABLED: '', PERF_ALLOWED_TARGETS: '', SMTP_HOST: '', MAIL_TRANSPORT: '' };
execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { env, stdio: 'inherit' });
execSync('node --test --test-concurrency=1 "tests/*.test.js"', { env, stdio: 'inherit' });
