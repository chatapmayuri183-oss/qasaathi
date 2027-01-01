import express from 'express';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { authenticate, canWrite, projectAccess } from './middleware/auth.js';
import { HttpError, ok } from './utils/http.js';
import auth from './routes/auth.js';
import projects from './routes/projects.js';
import testcases from './routes/testcases.js';
import bugs from './routes/bugs.js';
import apitests from './routes/apitests.js';
import dashboard from './routes/dashboard.js';
import ai from './routes/ai.js';
import requirements from './routes/requirements.js';
import testingPoints from './routes/testingPoints.js';
import reports from './routes/reports.js';
import testdata from './routes/testdata.js';
import overview from './routes/overview.js';
import documents from './routes/documents.js';
import security, { sandboxPublic } from './routes/security.js';
import automation from './routes/automation.js';
import performance from './routes/performance.js';
import runs, { releases } from './routes/runs.js';
import imports, { ci } from './routes/imports.js';
import invites from './routes/invites.js';
import jira from './routes/jira.js';
import sessions from './routes/sessions.js';
import { customFields, sharedSteps } from './routes/caseDesign.js';
import schedules from './routes/schedules.js';
import search from './routes/search.js';
import sso from './routes/sso.js';
import share from './routes/share.js';
import notifications from './routes/notifications.js';
import { openapiSpec } from './openapi.js';
import { aiStatus } from './ai/providers.js';

export const app = express();
app.set('trust proxy', config.isProd ? 1 : false);
app.use(helmet());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => ok(res, { status: 'up' }));
// Someone opening the API address directly is sent to the website.
app.get('/', (_req, res) => res.redirect(config.clientOrigin));
app.get('/api/docs/openapi.json', (_req, res) => res.json(openapiSpec()));

// The Demo Shop: a small practice site for the Automation Lab and performance tests.
// A tiny JSON API on the Demo Shop for performance tests: realistic, slightly varying response times.
app.get('/demo/api/products', async (_req, res) => {
  await new Promise((r) => setTimeout(r, 15 + Math.random() * 35));
  res.json([{ id: 1, name: 'Blue mug', price: 299 }, { id: 2, name: 'Red mug', price: 349 }, { id: 3, name: 'Notebook', price: 120 }]);
});
app.get('/demo/api/slow', async (_req, res) => { await new Promise((r) => setTimeout(r, 300 + Math.random() * 200)); res.json({ ok: true }); });
app.use('/demo', express.static(fileURLToPath(new URL('../public/demo', import.meta.url)), { extensions: ['html'] }));

app.use('/api/ci', ci); // has its own token and never reads the login cookie

// CSRF defence: browsers cannot add a custom header cross-site without a CORS preflight, which we never allow.
app.use('/api', (req, _res, next) => {
  // 'testpilot' is the value from before the rename; pages and scripts that still send it keep working.
  if (req.method !== 'GET' && !['qasaathi', 'testpilot'].includes(req.get('x-requested-with'))) throw new HttpError(403, 'Missing X-Requested-With header');
  next();
});

app.use('/api/sandbox', sandboxPublic); // intentionally vulnerable demo pages, isolated by CSP sandbox
app.use('/api/auth', auth);
app.use('/api/auth/sso', sso);
app.use('/api/share', share); // read-only release pages for people without an account
app.use('/api/invites', invites);
app.use('/api/search', authenticate, search);
app.use('/api/dashboard', authenticate, dashboard);
app.use('/api/notifications', authenticate, notifications);
app.use('/api/projects', authenticate, canWrite, projects);
app.use('/api/projects/:projectId/overview', authenticate, projectAccess, overview);
app.use('/api/projects/:projectId/testcases', authenticate, canWrite, projectAccess, testcases);
app.use('/api/projects/:projectId/runs', authenticate, canWrite, projectAccess, runs);
app.use('/api/projects/:projectId/imports', authenticate, canWrite, projectAccess, imports);
app.use('/api/projects/:projectId/jira', authenticate, canWrite, projectAccess, jira);
app.use('/api/projects/:projectId/sessions', authenticate, canWrite, projectAccess, sessions);
app.use('/api/projects/:projectId/shared-steps', authenticate, canWrite, projectAccess, sharedSteps);
app.use('/api/projects/:projectId/schedules', authenticate, canWrite, projectAccess, schedules);
app.use('/api/projects/:projectId/fields', authenticate, canWrite, projectAccess, customFields);
app.use('/api/projects/:projectId/releases', authenticate, canWrite, projectAccess, releases);
app.use('/api/projects/:projectId/bugs', authenticate, canWrite, projectAccess, bugs);
app.use('/api/projects/:projectId/api-tests', authenticate, canWrite, projectAccess, apitests);
app.use('/api/projects/:projectId/ai', authenticate, canWrite, projectAccess, ai);
app.use('/api/projects/:projectId/testing-points', authenticate, canWrite, projectAccess, testingPoints);
app.use('/api/projects/:projectId/requirements', authenticate, canWrite, projectAccess, requirements);
app.use('/api/projects/:projectId/reports', authenticate, canWrite, projectAccess, reports);
app.use('/api/projects/:projectId/test-data', authenticate, canWrite, projectAccess, testdata);
app.use('/api/projects/:projectId/documents', authenticate, canWrite, projectAccess, documents);
app.use('/api/security', authenticate, security);
app.use('/api/projects/:projectId/automation', authenticate, canWrite, projectAccess, automation);
app.use('/api/projects/:projectId/performance', authenticate, canWrite, projectAccess, performance);
app.get('/api/ai/status', authenticate, (_req, res) => ok(res, aiStatus()));

app.use((req) => { throw new HttpError(404, `No route for ${req.method} ${req.path}`); });

app.use((error, _req, res, _next) => {
  let { status = 500, message, details } = error;
  if (error.code === 'P2025') [status, message] = [404, 'Record not found'];
  else if (error.code === 'P2002') [status, message] = [409, 'That value already exists'];
  // Table or column missing: the code is newer than the database.
  else if (['P2021', 'P2022'].includes(error.code)) [status, message] = [503, config.isProd ? 'QASaathi is being updated. Please try again in a few minutes.' : 'The database needs an update. Stop the server and run: npm run migrate -w backend'];
  else if (error.name === 'PrismaClientInitializationError' || ['P1001', 'P1017'].includes(error.code)) {
    // Database stopped or unreachable: say so clearly instead of a generic 500.
    [status, message] = [503, config.isProd ? 'The database is not answering. Please try again in a minute.' : 'Database is not reachable. Is "npm run db" still running?'];
    console.error('Database is not reachable:', error.message);
  } else if (status >= 500 && !(error instanceof HttpError)) {
    // Unexpected bug: log the details, show the user a generic message.
    console.error(error);
    [status, message] = [500, 'Something went wrong on the server'];
  }
  res.status(status).json({ success: false, message, ...(details && { errors: details }) });
});
