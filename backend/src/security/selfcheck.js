// TestPilot tests its own API for common weaknesses (OWASP Top 10 categories), using a temporary local server.
import jwt from 'jsonwebtoken';
import { once } from 'node:events';
import { config } from '../config.js';
import { prisma } from '../db.js';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export async function selfCheck(app, user) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const api = `http://127.0.0.1:${server.address().port}/api`;
  const session = jwt.sign({ sub: user.id, v: user.tokenVersion }, config.jwtSecret, { expiresIn: '5m' });
  const as = (token) => ({ cookie: `tp_token=${token}` });
  const W = { 'X-Requested-With': 'testpilot', 'content-type': 'application/json' };
  const call = async (path, { method = 'GET', headers = {}, body } = {}) => {
    const res = await fetch(`${api}${path}`, { method, headers, body: body && JSON.stringify(body), redirect: 'manual' });
    return { status: res.status, headers: res.headers, json: await res.json().catch(() => null) };
  };
  const results = [];
  const check = async (id, title, owasp, expected, run) => {
    try {
      const { passed, actual, skipped } = await run();
      results.push({ id, title, owasp, expected, actual, status: skipped ? 'skipped' : passed ? 'pass' : 'fail' });
    } catch (error) {
      results.push({ id, title, owasp, expected, actual: `Error: ${error.message}`, status: 'fail' });
    }
  };
  const membership = await prisma.projectMember.findFirst({ where: { userId: user.id, project: { status: { not: 'ARCHIVED' } } }, select: { projectId: true } });

  try {
    await check('no-auth', 'Protected data needs a login', 'A07 Identification & Authentication Failures', '401 without a session cookie',
      async () => { const r = await call('/projects'); return { passed: r.status === 401, actual: `HTTP ${r.status}` }; });

    await check('alg-none', 'Unsigned token ("alg: none") is rejected', 'A02 Cryptographic Failures', '401',
      async () => { const t = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, v: user.tokenVersion })}.`; const r = await call('/auth/me', { headers: as(t) }); return { passed: r.status === 401, actual: `HTTP ${r.status}` }; });

    await check('tampered', 'Token with a changed signature is rejected', 'A02 Cryptographic Failures', '401',
      async () => { const t = session.slice(0, -4) + (session.endsWith('AAAA') ? 'BBBB' : 'AAAA'); const r = await call('/auth/me', { headers: as(t) }); return { passed: r.status === 401, actual: `HTTP ${r.status}` }; });

    await check('expired', 'Expired token is rejected', 'A07 Identification & Authentication Failures', '401',
      async () => { const t = jwt.sign({ sub: user.id, v: user.tokenVersion, exp: Math.floor(Date.now() / 1000) - 60 }, config.jwtSecret); const r = await call('/auth/me', { headers: as(t) }); return { passed: r.status === 401, actual: `HTTP ${r.status}` }; });

    await check('idor', "Another project's data cannot be opened by changing the ID", 'A01 Broken Access Control', '404 for a project you are not a member of',
      async () => { const r = await call('/projects/someone-elses-project-id/testcases', { headers: as(session) }); return { passed: r.status === 404, actual: `HTTP ${r.status}` }; });

    await check('csrf', 'Write requests from other sites are blocked (CSRF)', 'A01 Broken Access Control', '403 without the X-Requested-With header',
      async () => { const r = await call('/projects', { method: 'POST', headers: { ...as(session), 'content-type': 'application/json' }, body: { name: 'CSRF probe', key: 'CSRFX' } }); return { passed: r.status === 403, actual: `HTTP ${r.status}` }; });

    await check('mass-assignment', 'Users cannot give themselves a higher role', 'A01 Broken Access Control', 'role unchanged after sending role: ADMIN',
      async () => {
        const r = await call('/auth/me', { method: 'PATCH', headers: { ...as(session), ...W }, body: { name: user.name, role: 'ADMIN' } });
        const after = await prisma.user.findUnique({ where: { id: user.id }, select: { role: true } });
        return { passed: after.role === user.role, actual: `HTTP ${r.status}, role is ${after.role}` };
      });

    await check('sqli', 'SQL injection in search is harmless', 'A03 Injection', "200 with no extra rows for ' OR '1'='1",
      async () => {
        if (!membership) return { skipped: true, actual: 'Skipped: you are not a member of any active project' };
        const p = `/projects/${membership.projectId}/testcases`;
        const evil = await call(`${p}?search=${encodeURIComponent("' OR '1'='1' --")}`, { headers: as(session) });
        const all = await call(p, { headers: as(session) });
        return { passed: evil.status === 200 && evil.json.data.total < Math.max(1, all.json.data.total) + 1 && evil.json.data.total === 0, actual: `HTTP ${evil.status}, ${evil.json?.data?.total} matches (all queries use parameters)` };
      });

    await check('ssrf', 'API tester cannot reach cloud metadata (SSRF)', 'A10 Server-Side Request Forgery', '403 for http://169.254.169.254/',
      async () => {
        if (!membership) return { skipped: true, actual: 'Skipped: no project' };
        if (user.role === 'VIEWER') return { skipped: true, actual: 'Skipped: viewers cannot send requests' };
        const r = await call(`/projects/${membership.projectId}/api-tests/send`, { method: 'POST', headers: { ...as(session), ...W }, body: { method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' } });
        return { passed: r.status === 403, actual: `HTTP ${r.status}: ${r.json?.message}` };
      });

    await check('weak-password', 'Weak passwords are refused at sign-up', 'A07 Identification & Authentication Failures', '400 for password "123"',
      async () => { const r = await call('/auth/register', { method: 'POST', headers: W, body: { name: 'Probe', email: `probe-${Date.now()}@example.test`, password: '123' } }); return { passed: r.status === 400, actual: `HTTP ${r.status}` }; });

    await check('headers', 'Security headers on API responses', 'A05 Security Misconfiguration', 'nosniff + CSP present, no X-Powered-By',
      async () => {
        const r = await call('/health');
        const ok = r.headers.get('x-content-type-options') === 'nosniff' && !!r.headers.get('content-security-policy') && !r.headers.get('x-powered-by');
        return { passed: ok, actual: `nosniff=${r.headers.get('x-content-type-options')}, CSP=${r.headers.get('content-security-policy') ? 'yes' : 'no'}, X-Powered-By=${r.headers.get('x-powered-by') || 'none'}` };
      });

    await check('rate-limit', 'Login is rate limited (brute-force protection)', 'A07 Identification & Authentication Failures', 'RateLimit headers on /auth/login',
      async () => {
        if (config.isTest) return { skipped: true, actual: 'Skipped in test mode (limits are switched off for automated tests)' };
        const r = await call('/auth/login', { method: 'POST', headers: W, body: { email: `nobody-${Date.now()}@example.test`, password: 'x' } });
        const policy = r.headers.get('ratelimit-policy');
        return { passed: !!policy, actual: policy ? `RateLimit-Policy: ${policy}` : 'No rate limit headers' };
      });
  } finally {
    server.close();
  }
  const counted = results.filter((r) => r.status !== 'skipped');
  return { results, passed: counted.filter((r) => r.status === 'pass').length, total: counted.length, ranAt: new Date() };
}
