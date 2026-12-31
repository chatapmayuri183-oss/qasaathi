import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { logActivity } from '../middleware/auth.js';
import { safeRequest } from '../utils/safeRequest.js';
import { openRun, recordAutomated } from '../utils/automated.js';
import { getPath, runAssertions } from '../utils/assertions.js';
import { decrypt, encrypt } from '../utils/secrets.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const limiter = rateLimit({ windowMs: 60_000, limit: 60, skip: () => config.isTest, keyGenerator: (req) => req.user.id,
  message: { success: false, message: 'Too many requests, wait a minute' } });

const pair = z.object({ key: z.string().max(200), value: z.string().max(4000) });
const extractRule = z.object({ variable: z.string().trim().regex(/^[A-Za-z_][\w.-]*$/, 'variable names use letters, digits, _ . -').max(50), path: z.string().trim().min(1).max(200) });
const requestSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  url: z.string().trim().min(1).max(2000),
  headers: z.array(pair).max(30).default([]),
  query: z.array(pair).max(30).default([]),
  body: z.string().max(100_000).default(''),
  assertions: z.array(z.object({
    type: z.enum(['status', 'time', 'contains', 'json', 'schema']),
    path: z.string().max(200).optional(), expected: z.string().max(20_000),
  })).max(20).default([]),
  extract: z.array(extractRule).max(10).default([]),
});
const authSchema = z.object({ type: z.enum(['none', 'bearer', 'basic']), token: z.string().max(4000).optional(),
  username: z.string().max(200).optional(), password: z.string().max(200).optional() }).default({ type: 'none' });

const SECRET = /authorization|cookie|api[-_]?key|token|secret|password/i;
const VAR = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
const hasVar = (s) => /\{\{\s*[A-Za-z_][\w.-]*\s*\}\}/.test(s);

// ---- environment variables ----
async function loadEnvironment(projectId, environmentId) {
  if (!environmentId) return { name: null, vars: {}, secrets: [] };
  const env = await prisma.apiEnvironment.findFirst({ where: { id: environmentId, projectId } });
  if (!env) throw new HttpError(404, 'Environment not found');
  const vars = {};
  const secrets = [];
  for (const v of env.variables) {
    vars[v.key] = v.secret ? decrypt(v.value) : v.value;
    if (v.secret && vars[v.key]) secrets.push(vars[v.key]);
  }
  return { name: env.name, vars, secrets };
}

function substitute(text, vars, missing) {
  return String(text ?? '').replace(VAR, (match, name) => {
    if (Object.hasOwn(vars, name)) return vars[name];
    missing.add(name);
    return match;
  });
}

/** Hides secret values and secret-looking query parameters before anything is stored. */
function redact(text, secrets) {
  let out = String(text);
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('***');
  try {
    const url = new URL(out);
    for (const key of [...url.searchParams.keys()]) if (SECRET.test(key)) url.searchParams.set(key, '***');
    url.username = ''; url.password = '';
    return url.href;
  } catch { return out.split('?')[0]; }
}

/**
 * The single pipeline behind "Send" and the collection runner:
 * substitute {{variables}} → build headers/auth → safe request (SSRF checks) → assertions → extract variables → history row.
 */
async function execute(req, data, auth, env) {
  const missing = new Set();
  const sub = (s) => substitute(s, env.vars, missing);
  let url;
  try { url = new URL(sub(data.url)); } catch { throw new HttpError(400, `Enter a full URL, for example https://api.github.com${missing.size ? ` (unknown variables: ${[...missing].join(', ')})` : ''}`); }
  data.query.filter((q) => q.key).forEach((q) => url.searchParams.append(sub(q.key), sub(q.value)));

  const headers = Object.fromEntries(data.headers.filter((h) => h.key).map((h) => [sub(h.key).trim().toLowerCase(), sub(h.value)]));
  if (Object.entries(headers).some(([k, v]) => !/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(k) || /[\r\n]/.test(v))) throw new HttpError(400, 'Invalid header name or value');
  if (auth.type === 'bearer') headers.authorization = `Bearer ${sub(auth.token || '')}`;
  if (auth.type === 'basic') headers.authorization = `Basic ${Buffer.from(`${sub(auth.username || '')}:${sub(auth.password || '')}`).toString('base64')}`;
  const body = data.method === 'GET' ? undefined : sub(data.body) || undefined;
  if (body && !headers['content-type']) headers['content-type'] = 'application/json';

  const response = await safeRequest({ method: data.method, url: url.href, headers, body });
  const checks = response.error ? [] : runAssertions(data.assertions.map((a) => ({ ...a, expected: sub(a.expected) })), response);
  const passedChecks = checks.filter((c) => c.passed).length;
  const passed = !response.error && (checks.length ? passedChecks === checks.length : response.status < 400);

  const extracted = {};
  if (!response.error && data.extract.length) {
    let json;
    try { json = JSON.parse(response.body); } catch { json = undefined; }
    for (const rule of data.extract) {
      const value = json === undefined ? undefined : getPath(json, rule.path);
      if (value !== undefined && value !== null) extracted[rule.variable] = typeof value === 'string' ? value : JSON.stringify(value);
    }
  }

  await prisma.apiExecution.create({ data: {
    projectId: req.project.id, userId: req.user.id, method: data.method, url: redact(url.href, env.secrets),
    statusCode: response.status ?? null, durationMs: response.durationMs, passed, passedChecks,
    totalChecks: checks.length, error: response.error ?? null,
  } });
  return { ...response, checks, passed, requestUrl: redact(url.href, env.secrets), unresolved: [...missing], extracted };
}

router.post('/send', limiter, async (req, res) => {
  const data = parse(requestSchema.extend({ auth: authSchema, environmentId: z.string().optional() }), req.body);
  const env = await loadEnvironment(req.project.id, data.environmentId);
  const result = await execute(req, data, data.auth, env);
  ok(res, result, result.error ? 'Request failed' : 'Response received');
});

router.get('/history', async (req, res) => ok(res, await prisma.apiExecution.findMany({
  where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, take: 30,
})));

// ---- saved requests ----
router.get('/saved', async (req, res) => ok(res, await prisma.apiRequest.findMany({
  where: { projectId: req.project.id }, orderBy: [{ collection: 'asc' }, { createdAt: 'asc' }], include: { testCase: { select: { code: true, title: true } } },
})));

const savedData = async (req) => {
  const data = parse(requestSchema.extend({ testCaseId: z.preprocess((v) => v || null, z.string().nullable()).optional(), name: z.string().trim().min(1).max(100), collection: z.string().trim().max(60).default('General') }), req.body);
  if (data.testCaseId && !(await prisma.testCase.findFirst({ where: { id: data.testCaseId, projectId: req.project.id } }))) throw new HttpError(400, 'Test case does not belong to this project');
  // Credentials are never stored: secret-looking values are blanked unless they are {{variable}} references.
  const blank = (list) => list.map((p) => (SECRET.test(p.key) && !hasVar(p.value) ? { ...p, value: '' } : p));
  return {
    ...data, collection: data.collection || 'General', headers: blank(data.headers), query: blank(data.query),
    url: hasVar(data.url) ? data.url : redact(data.url, []), projectId: req.project.id,
  };
};

router.post('/saved', async (req, res) => {
  const saved = await prisma.apiRequest.create({ data: await savedData(req) });
  await logActivity(prisma, req, `Saved API request "${saved.name}"`);
  ok(res, saved, 'Request saved', 201);
});

router.put('/saved/:id', async (req, res) => {
  const existing = await prisma.apiRequest.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!existing) throw new HttpError(404, 'Saved request not found');
  const saved = await prisma.apiRequest.update({ where: { id: existing.id }, data: await savedData(req) });
  await logActivity(prisma, req, `Updated API request "${saved.name}"`);
  ok(res, saved, 'Request updated');
});

router.delete('/saved/:id', async (req, res) => {
  await prisma.apiRequest.deleteMany({ where: { id: req.params.id, projectId: req.project.id } });
  ok(res, null, 'Saved request deleted');
});

// ---- environments ----
const variableSchema = z.object({
  key: z.string().trim().regex(/^[A-Za-z_][\w.-]*$/, 'variable names use letters, digits, _ . -').max(50),
  value: z.string().max(4000).default(''),
  secret: z.boolean().default(false),
});
const publicEnv = (env) => ({ ...env, variables: env.variables.map((v) => (v.secret ? { key: v.key, value: '', secret: true, hasValue: !!v.value } : v)) });

router.get('/environments', async (req, res) => ok(res, (await prisma.apiEnvironment.findMany({
  where: { projectId: req.project.id }, orderBy: { name: 'asc' },
})).map(publicEnv)));

async function saveEnvironment(req, existing) {
  const data = parse(z.object({ name: z.string().trim().min(1).max(60), variables: z.array(variableSchema).max(100) }), req.body);
  const keys = data.variables.map((v) => v.key);
  if (new Set(keys).size !== keys.length) throw new HttpError(400, 'Variable names must be unique');
  const old = Object.fromEntries((existing?.variables || []).map((v) => [v.key, v]));
  // Secret values are encrypted; an empty secret value means "keep the stored one".
  const variables = data.variables.map((v) => {
    if (!v.secret) return { key: v.key, value: v.value, secret: false };
    if (!v.value && old[v.key]?.secret) return old[v.key];
    return { key: v.key, value: v.value ? encrypt(v.value) : '', secret: true };
  });
  const dupe = await prisma.apiEnvironment.findFirst({ where: { projectId: req.project.id, name: data.name, ...(existing && { id: { not: existing.id } }) } });
  if (dupe) throw new HttpError(409, 'An environment with this name already exists');
  return { name: data.name, variables };
}

router.post('/environments', async (req, res) => {
  const env = await prisma.apiEnvironment.create({ data: { ...(await saveEnvironment(req)), projectId: req.project.id } });
  ok(res, publicEnv(env), 'Environment created', 201);
});

router.put('/environments/:id', async (req, res) => {
  const existing = await prisma.apiEnvironment.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!existing) throw new HttpError(404, 'Environment not found');
  const env = await prisma.apiEnvironment.update({ where: { id: existing.id }, data: await saveEnvironment(req, existing) });
  ok(res, publicEnv(env), 'Environment saved');
});

router.delete('/environments/:id', async (req, res) => {
  const { count } = await prisma.apiEnvironment.deleteMany({ where: { id: req.params.id, projectId: req.project.id } });
  if (!count) throw new HttpError(404, 'Environment not found');
  ok(res, null, 'Environment deleted');
});

// ---- collection runner ----
/** Also used by schedules. `req` needs only the project and the user. */
export async function runCollection(req, body) {
  const { collection, environmentId, stopOnFailure, testRunId } = parse(z.object({
    collection: z.string().trim().min(1).max(60), environmentId: z.string().optional(), stopOnFailure: z.boolean().default(false), testRunId: z.string().optional(),
  }), body);
  const requests = await prisma.apiRequest.findMany({ where: { projectId: req.project.id, collection }, orderBy: { createdAt: 'asc' }, take: 50 });
  if (!requests.length) throw new HttpError(404, 'This collection has no saved requests');
  const testRun = await openRun(req.project.id, testRunId);
  const env = await loadEnvironment(req.project.id, environmentId);
  const started = Date.now();
  const results = [];
  for (const saved of requests) {
    let result;
    try {
      // Values extracted by earlier requests (for example a login token) are available to later ones.
      result = await execute(req, { ...saved, extract: saved.extract || [] }, { type: 'none' }, env);
      Object.assign(env.vars, result.extracted);
    } catch (error) {
      result = { passed: false, error: error.message, checks: [], durationMs: 0, unresolved: [] };
    }
    results.push({ name: saved.name, testCaseId: saved.testCaseId, method: saved.method, url: result.requestUrl || saved.url, status: result.status ?? null,
      durationMs: result.durationMs, passed: result.passed, error: result.error || null, checks: result.checks,
      unresolved: result.unresolved, extracted: Object.keys(result.extracted || {}) });
    if (stopOnFailure && !result.passed) break;
  }
  const run = await prisma.apiCollectionRun.create({ data: {
    projectId: req.project.id, collection, environment: env.name, total: results.length,
    passed: results.filter((r) => r.passed).length, durationMs: Date.now() - started, results,
  } });
  await logActivity(prisma, req, `Ran collection "${collection}": ${run.passed}/${run.total} passed`);
  // Requests that belong to a test case also give it a result.
  const recorded = await recordAutomated({ project: req.project, userId: req.user.id, source: 'API', run: testRun, environment: env.name || '',
    tests: results.map((r) => ({ name: r.name, caseId: r.testCaseId, status: r.passed ? 'PASSED' : 'FAILED',
      message: r.error || r.checks.filter((c) => !c.passed).map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ''}`).join('; ') || (r.passed ? '' : `Status ${r.status}`) })) });
  return { ...run, testCases: recorded.results, testRun: recorded.run };
}
router.post('/run-collection', limiter, async (req, res) => {
  const run = await runCollection(req, req.body);
  ok(res, run, `Collection finished: ${run.passed}/${run.total} passed`, 201);
});

router.get('/runs', async (req, res) => ok(res, await prisma.apiCollectionRun.findMany({
  where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, take: 20,
})));

export default router;
