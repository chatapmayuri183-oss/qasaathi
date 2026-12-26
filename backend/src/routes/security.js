import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { once } from 'node:events';
import { z } from 'zod';
import { config } from '../config.js';
import { analyzeHeaders } from '../security/headers.js';
import { selfCheck } from '../security/selfcheck.js';
import { sandboxLogin, sandboxSearch, xssPage } from '../security/sandbox.js';
import { safeRequest } from '../utils/safeRequest.js';
import { HttpError, ok, parse } from '../utils/http.js';

// ---- Public sandbox page (reflected XSS demo). Runs in a CSP sandbox: an opaque origin with no access to TestPilot. ----
export const sandboxPublic = Router();
sandboxPublic.get('/xss', (req, res) => {
  const mode = ['vulnerable', 'escaped', 'csp'].includes(req.query.mode) ? req.query.mode : 'vulnerable';
  const { html, csp } = xssPage(String(req.query.q || '').slice(0, 2000), mode);
  res.set({ 'Content-Security-Policy': csp, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.removeHeader('X-Frame-Options'); // shown inside TestPilot's own iframe
  res.send(html);
});
// A deliberately small limit so the rate-limit checker has something to find.
sandboxPublic.get('/limited', rateLimit({ windowMs: 10_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => req.get('x-probe-id') || 'anon', message: { success: false, message: 'Too many requests' } }), (_req, res) => ok(res, { pong: true }));

// ---- Authenticated security lab ----
const router = Router();
const burst = rateLimit({ windowMs: 60_000, limit: 10, skip: () => config.isTest, keyGenerator: (req) => req.user.id,
  message: { success: false, message: 'Too many security checks, wait a minute' } });

router.post('/headers', burst, async (req, res) => {
  const { url } = parse(z.object({ url: z.string().trim().url('Enter a full URL, for example https://example.com').max(2000) }), req.body);
  const response = await safeRequest({ method: 'GET', url, headers: { 'user-agent': 'TestPilot-SecurityLab/1.0' } });
  if (response.error) throw new HttpError(502, response.error);
  ok(res, { url: response.finalUrl || url, status: response.status, ...analyzeHeaders(response.headers, response.finalUrl || url) });
});

router.post('/self-check', burst, async (req, res) => ok(res, await selfCheck(req.app, req.user)));

router.post('/sandbox/sqli/login', async (req, res) => ok(res, await sandboxLogin(parse(z.object({
  username: z.string().max(500), password: z.string().max(500), mode: z.enum(['vulnerable', 'safe']),
}), req.body))));

router.post('/sandbox/sqli/search', async (req, res) => ok(res, await sandboxSearch(parse(z.object({
  q: z.string().max(500), mode: z.enum(['vulnerable', 'safe']),
}), req.body))));

/** Sends a burst of requests to the sandbox, or to a host the administrator listed in SECURITY_ALLOWED_TARGETS. */
router.post('/rate-limit', burst, async (req, res) => {
  const { target, url, count } = parse(z.object({ target: z.enum(['sandbox', 'url']), url: z.string().max(2000).optional(), count: z.number().int().min(2).max(50) }), req.body);
  const allowed = (process.env.SECURITY_ALLOWED_TARGETS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  let send;
  let server;
  if (target === 'sandbox') {
    server = req.app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const probe = `${req.user.id}-${Date.now()}`;
    send = async () => { const t = Date.now(); const r = await fetch(`http://127.0.0.1:${server.address().port}/api/sandbox/limited`, { headers: { 'x-probe-id': probe } }); return { status: r.status, retryAfter: r.headers.get('retry-after'), ms: Date.now() - t }; };
  } else {
    let parsed;
    try { parsed = new URL(url); } catch { throw new HttpError(400, 'Enter a full URL'); }
    const host = `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? 443 : 80)}`.toLowerCase();
    if (!allowed.includes(host)) throw new HttpError(403, `Bursts are only sent to the sandbox or to hosts listed in SECURITY_ALLOWED_TARGETS (${host} is not). Only test systems you own.`);
    send = async () => { const r = await safeRequest({ method: 'GET', url }); return { status: r.status ?? 0, retryAfter: r.headers?.['retry-after'] || null, ms: r.durationMs }; };
  }
  const results = [];
  try { for (let i = 0; i < count; i += 1) results.push(await send()); } finally { server?.close(); }
  const firstLimited = results.findIndex((r) => r.status === 429);
  const statuses = results.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  ok(res, { results, statuses, limited: firstLimited >= 0, firstLimitedAt: firstLimited >= 0 ? firstLimited + 1 : null, retryAfter: results[firstLimited]?.retryAfter || null });
});

export default router;
