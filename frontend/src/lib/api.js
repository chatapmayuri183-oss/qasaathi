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
    if (res.status === 401 && !path.startsWith('/auth/')) window.location.assign('/login');
    throw new Error(json?.message || `The server did not answer properly (${res.status}). Please try again in a minute.`);
  }
  return json.data;
}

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
