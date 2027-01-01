import { rememberPage } from './drafts.js';

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'X-Requested-With': 'testpilot', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your internet connection and try again.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    if (res.status === 401 && !path.startsWith('/auth/')) { rememberPage(); window.location.assign('/login'); }
    const error = new Error(json?.message || `The server did not answer properly (${res.status}). Please try again in a minute.`);
    if (json) error.status = res.status; // set only when QASaathi itself answered, not the host's "starting up" page
    throw error;
  }
  return json.data;
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Finds out who is logged in: the user, or null. The free server sleeps when nobody uses it and needs about a minute
 * to start, so this keeps asking until QASaathi answers. After two minutes it gives up with an error.
 */
export async function findSession({ every = 3000, giveUpAfter = 120_000 } = {}) {
  const started = Date.now();
  for (;;) {
    try { return await api('/auth/me'); } catch (err) {
      if (err.status && err.status < 500) return null;
      if (Date.now() - started > giveUpAfter) throw err;
    }
    await wait(every);
  }
}

/** "Dec 31, 2026, 1:08 PM" and "Dec 31, 2026", in the reader's own language and time. The month is a word, so nobody reads 1/2 as the wrong day. */
export const dateTime = (v) => new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const dateOnly = (v) => new Date(v).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** Activity lines keep results in capitals (PASSED, NOT_RUN); people read "Passed" and "Not Run". Names in quotes stay as written. */
export const plainText = (s) => s.split('"').map((part, i) => (i % 2 ? part : part.replace(/\b[A-Z]{3,}(_[A-Z]+)*\b(?!-)/g, (w) => (RESULT_WORDS.has(w) ? label(w) : w)))).join('"');
const RESULT_WORDS = new Set(['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'VERIFIED', 'CLOSED', 'REOPENED', 'CRITICAL', 'HIGH', 'MEDIUM']);

const ACRONYMS = { qa: 'QA', ui: 'UI', api: 'API' };
export const label = (v) => String(v || '').toLowerCase().split('_')
  .map((w) => ACRONYMS[w] || w[0]?.toUpperCase() + w.slice(1)).join(' ');

export const store = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* preference only */ } },
};

/** Uploads one file as the raw request body (the server checks its real type). */
export async function upload(path, file, name = file.name) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'testpilot', 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) },
      body: file,
    });
  } catch { throw new Error('Cannot reach the server. Check your internet connection and try again.'); }
  const json = await res.json().catch(() => null);
  if (res.status === 413) throw new Error(`${name} is larger than 5 MB`);
  if (!res.ok || !json) throw new Error(json?.message || `Upload failed (${res.status})`);
  return json.data;
}
