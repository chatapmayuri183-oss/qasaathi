// Grades HTTP security headers and cookie flags from one normal GET request (passive, like a browser visit).
const has = (h, name) => h[name] !== undefined;
const first = (v) => (Array.isArray(v) ? v[0] : v);

export function analyzeHeaders(headers, url) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const https = url.startsWith('https:');
  const csp = String(first(h['content-security-policy']) || '');
  const checks = [];
  const add = (id, title, status, detail, weight, fix) => checks.push({ id, title, status, detail, weight, fix });

  const hsts = String(first(h['strict-transport-security']) || '');
  const maxAge = Number(hsts.match(/max-age=(\d+)/i)?.[1] || 0);
  if (!https) add('hsts', 'Strict-Transport-Security (HSTS)', 'info', 'Not applicable: the site was tested over plain HTTP.', 0, 'Serve the site over HTTPS, then add HSTS.');
  else add('hsts', 'Strict-Transport-Security (HSTS)', maxAge >= 15_552_000 ? 'pass' : hsts ? 'warn' : 'fail',
    hsts ? `max-age=${maxAge} (${Math.round(maxAge / 86400)} days)` : 'Missing: browsers may connect over HTTP first.', 20,
    'Strict-Transport-Security: max-age=31536000; includeSubDomains');

  add('csp', 'Content-Security-Policy', !csp ? 'fail' : /script-src[^;]*'unsafe-inline'|default-src[^;]*'unsafe-inline'/.test(csp) ? 'warn' : 'pass',
    !csp ? 'Missing: injected scripts would run freely.' : /'unsafe-inline'/.test(csp) ? "Present, but allows 'unsafe-inline' scripts." : csp.slice(0, 160), 20,
    "Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'");

  add('nosniff', 'X-Content-Type-Options', String(first(h['x-content-type-options'])).toLowerCase() === 'nosniff' ? 'pass' : 'fail',
    has(h, 'x-content-type-options') ? String(first(h['x-content-type-options'])) : 'Missing: browsers may guess file types.', 10, 'X-Content-Type-Options: nosniff');

  const xfo = String(first(h['x-frame-options']) || '').toUpperCase();
  const frameAncestors = /frame-ancestors/i.test(csp);
  add('clickjacking', 'Clickjacking protection', ['DENY', 'SAMEORIGIN'].includes(xfo) || frameAncestors ? 'pass' : 'fail',
    frameAncestors ? 'CSP frame-ancestors is set' : xfo ? `X-Frame-Options: ${xfo}` : 'Missing: the page can be framed by other sites.', 15,
    "X-Frame-Options: DENY (or CSP frame-ancestors 'none')");

  add('referrer', 'Referrer-Policy', has(h, 'referrer-policy') ? 'pass' : 'warn',
    has(h, 'referrer-policy') ? String(first(h['referrer-policy'])) : 'Missing: full URLs may leak to other sites.', 10, 'Referrer-Policy: strict-origin-when-cross-origin');

  add('permissions', 'Permissions-Policy', has(h, 'permissions-policy') ? 'pass' : 'warn',
    has(h, 'permissions-policy') ? String(first(h['permissions-policy'])).slice(0, 120) : 'Missing: camera, microphone etc. are not restricted.', 5, 'Permissions-Policy: camera=(), microphone=(), geolocation=()');

  add('coop', 'Cross-Origin-Opener-Policy', has(h, 'cross-origin-opener-policy') ? 'pass' : 'warn',
    has(h, 'cross-origin-opener-policy') ? String(first(h['cross-origin-opener-policy'])) : 'Missing.', 5, 'Cross-Origin-Opener-Policy: same-origin');

  const server = String(first(h.server) || '');
  const leaks = [has(h, 'x-powered-by') && `X-Powered-By: ${first(h['x-powered-by'])}`, /\d/.test(server) && `Server: ${server}`].filter(Boolean);
  add('leaks', 'Technology disclosure', leaks.length ? 'warn' : 'pass', leaks.length ? `Reveals ${leaks.join(', ')}` : 'No version information exposed.', 10,
    'Remove X-Powered-By and version numbers from the Server header.');

  const cookies = [].concat(h['set-cookie'] || []);
  for (const raw of cookies) {
    const name = raw.split('=')[0];
    const flags = raw.toLowerCase();
    const missing = [https && !flags.includes('secure') && 'Secure', !flags.includes('httponly') && 'HttpOnly', !flags.includes('samesite') && 'SameSite'].filter(Boolean);
    add(`cookie:${name}`, `Cookie "${name}"`, missing.length ? 'warn' : 'pass', missing.length ? `Missing flags: ${missing.join(', ')}` : 'Secure flags set.', 5,
      'Set-Cookie: name=value; Secure; HttpOnly; SameSite=Lax');
  }

  const scored = checks.filter((c) => c.weight);
  const total = scored.reduce((s, c) => s + c.weight, 0);
  const got = scored.reduce((s, c) => s + (c.status === 'pass' ? c.weight : c.status === 'warn' ? c.weight / 2 : 0), 0);
  const score = total ? Math.round((got / total) * 100) : 0;
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  return { score, grade, checks };
}
