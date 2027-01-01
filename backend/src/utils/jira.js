// Talks to Jira with the project's own connection. Works with Jira Cloud (free for up to 10 people) and Jira Data Center.
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from './http.js';
import { safeRequest } from './safeRequest.js';
import { decrypt } from './secrets.js';

/** https only, so the token never travels unprotected. Addresses in API_ALLOWED_PRIVATE_HOSTS are for local tests. */
export function jiraAddress(raw) {
  let url;
  try { url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new HttpError(400, 'Enter the address of your Jira, for example https://your-team.atlassian.net'); }
  if (url.protocol !== 'https:' && !config.allowedPrivateHosts.includes(url.host)) throw new HttpError(400, 'The Jira address must start with https://');
  // People paste the address of a page inside Jira; everything before /browse, /jira or /rest is what we need.
  return url.origin + url.pathname.replace(/\/(browse|jira|rest|projects|secure|issues)(\/.*)?$/, '').replace(/\/+$/, '');
}

export async function connectionOf(projectId) {
  const c = await prisma.jiraConnection.findUnique({ where: { projectId } });
  if (!c) throw new HttpError(409, 'This project is not connected to Jira yet. A project lead can connect it in Projects, Manage');
  const token = decrypt(c.token);
  if (!token) throw new HttpError(409, 'The saved Jira token can no longer be read. Enter it again in Projects, Manage');
  return { ...c, token };
}

const MESSAGES = {
  401: 'Jira did not accept the email and API token. Tokens expire after at most a year; create a new one and save it again',
  403: 'The Jira account of this connection is not allowed to do this',
  404: 'Jira could not find this. Check the address, the project key and the issue key',
  429: 'Jira is busy. Try again in a minute',
};

export async function jira(c, method, path, body) {
  const res = await safeRequest({ method, url: `${c.baseUrl}/rest/api/2${path}`, body: body && JSON.stringify(body), headers: {
    authorization: `Basic ${Buffer.from(`${c.email}:${c.token}`).toString('base64')}`, accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'QASaathi' } });
  if (res.error) throw new HttpError(502, `Jira did not answer. ${res.error}`);
  let json = null;
  try { json = JSON.parse(res.body); } catch { /* not JSON: a login page or an empty answer */ }
  if (res.status >= 400) {
    const why = json && [...(json.errorMessages || []), ...Object.entries(json.errors || {}).map(([k, v]) => `${k}: ${v}`)].join('; ').slice(0, 300);
    throw new HttpError(res.status === 429 ? 429 : 400, res.status === 401 || !why ? MESSAGES[res.status] || `Jira answered with status ${res.status}` : `Jira says: ${why}`);
  }
  if (!json) throw new HttpError(400, 'This address does not answer like Jira. Use the address you see when Jira is open, for example https://your-team.atlassian.net');
  return json;
}

export async function readIssue(c, key) {
  const issue = await jira(c, 'GET', `/issue/${encodeURIComponent(key)}?fields=summary,status`);
  return { jiraKey: issue.key, jiraUrl: `${c.baseUrl}/browse/${issue.key}`, jiraStatus: issue.fields?.status?.name || '', jiraCheckedAt: new Date() };
}
