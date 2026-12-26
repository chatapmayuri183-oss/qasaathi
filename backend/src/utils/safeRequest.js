// Outbound HTTP for the API tester, with SSRF protection.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import { config } from '../config.js';
import { HttpError } from './http.js';

const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const BLOCKED_HEADERS = ['host', 'content-length', 'connection', 'transfer-encoding', 'upgrade', 'proxy-authorization'];

export const isPublicIp = (ip) => ipaddr.isValid(ip) && ipaddr.process(ip).range() === 'unicast';

/** Validates a URL and returns the single IP we will connect to. */
export async function resolveTarget(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new HttpError(400, 'Enter a valid absolute URL'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, 'Only http and https URLs are allowed');
  if (url.username || url.password) throw new HttpError(400, 'Use the Auth tab instead of credentials in the URL');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  let addresses;
  try {
    addresses = ipaddr.isValid(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw new HttpError(400, `Could not resolve host "${host}"`);
  }
  const allowed = config.allowedPrivateHosts.includes(`${url.hostname}:${port}`);
  if (!allowed && !addresses.every((a) => isPublicIp(a.address))) {
    throw new HttpError(403, 'Blocked: this address is private, local or reserved');
  }
  return { url, address: addresses[0].address };
}

// Connecting to the checked IP (not re-resolving) prevents DNS rebinding.
function once({ url, address }, method, headers, body, signal) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const family = address.includes(':') ? 6 : 4;
    const req = lib.request(url, {
      method, headers, signal, agent: false,
      lookup: (_h, opts, cb) => (opts.all ? cb(null, [{ address, family }]) : cb(null, address, family)),
    }, (res) => {
      const chunks = [];
      let size = 0;
      let truncated = false;
      const done = () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8'), truncated });
      res.on('data', (chunk) => {
        if (truncated) return;
        const room = MAX_BYTES - size;
        chunks.push(chunk.subarray(0, room));
        size += Math.min(chunk.length, room);
        if (chunk.length > room) { truncated = true; done(); res.destroy(); }
      });
      res.on('end', done);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

export async function safeRequest({ method, url, headers = {}, body }) {
  let current = url;
  let currentMethod = method;
  let currentBody = body;
  const clean = Object.fromEntries(Object.entries(headers)
    .map(([k, v]) => [k.toLowerCase(), v]).filter(([k]) => !BLOCKED_HEADERS.includes(k)));
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const started = performance.now();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const target = await resolveTarget(current); // re-checked on every redirect
    const sendHeaders = { ...clean };
    if (currentBody) sendHeaders['content-length'] = Buffer.byteLength(currentBody);
    let response;
    try {
      response = await once(target, currentMethod, sendHeaders, currentBody || undefined, signal);
    } catch (error) {
      const reason = signal.aborted ? `Timed out after ${TIMEOUT_MS / 1000}s` : error.code || error.message;
      return { error: `Request failed: ${reason}`, durationMs: Math.round(performance.now() - started) };
    }
    const location = response.headers.location;
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      return { ...response, durationMs: Math.round(performance.now() - started), finalUrl: target.url.href };
    }
    const next = new URL(location, target.url);
    if (next.origin !== target.url.origin) { delete clean.authorization; delete clean.cookie; }
    if (response.status === 303 || ([301, 302].includes(response.status) && currentMethod === 'POST')) {
      currentMethod = 'GET';
      currentBody = undefined;
    }
    current = next.href;
  }
  return { error: 'Too many redirects', durationMs: Math.round(performance.now() - started) };
}
