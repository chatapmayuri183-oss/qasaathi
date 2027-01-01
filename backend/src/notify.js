// In-app notifications (always) plus optional email, following each user's preferences.
import nodemailer from 'nodemailer';
import { config } from './config.js';
import { prisma } from './db.js';

export const NOTIFICATION_TYPES = {
  bugAssigned: 'A bug is assigned to me',
  bugStatus: 'A bug I reported changes status',
  mention: 'Someone mentions me in a comment',
  bugComment: 'Someone comments on a bug I am part of',
  runAssigned: 'Tests in a run are assigned to me',
  reviewAsked: 'Someone asks me to review a test case',
  reviewDone: 'My test case is reviewed',
  runFinished: 'My automation or performance run finishes',
  scheduleFailed: 'A run I scheduled fails',
  projectAdded: 'I am added to a project',
};
export const DEFAULT_PREFS = { email: { bugAssigned: true, bugStatus: true, mention: true, bugComment: false, runAssigned: true, reviewAsked: true, reviewDone: false, runFinished: false, scheduleFailed: true, projectAdded: true } };
export const prefsOf = (user) => ({ email: { ...DEFAULT_PREFS.email, ...(user.notificationPrefs?.email || {}) } });

export const outbox = []; // last emails, kept in memory for tests and local debugging

let transport;
export function mailStatus() {
  if (process.env.MAIL_TRANSPORT === 'memory') return { configured: true, mode: 'memory' };
  // Brevo's HTTPS API works where SMTP ports are blocked (for example Render's free plan).
  if (process.env.BREVO_API_KEY) return { configured: true, mode: 'brevo-api' };
  return process.env.SMTP_HOST ? { configured: true, mode: 'smtp', host: process.env.SMTP_HOST } : { configured: false, mode: 'none' };
}

/** "QASaathi <me@x.com>" → { name, email } */
export function parseSender(from) {
  const m = String(from).match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].replace(/^"|"$/g, '') || undefined, email: m[2].trim() } : { email: String(from).trim() };
}

const MAIL_TIMEOUT_MS = 15_000;

async function sendViaBrevo(mail) {
  const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: parseSender(mail.from), to: String(mail.to).split(',').map((e) => ({ email: e.trim() })).filter((t) => t.email), subject: mail.subject, textContent: mail.text }),
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Brevo API ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Sends an email. Never throws and never waits longer than about 15 seconds. */
export async function sendMail({ to, subject, text }) {
  const status = mailStatus();
  const mail = { from: process.env.SMTP_FROM || 'QASaathi <no-reply@example.com>', to, subject, text };
  if (status.mode === 'memory') { outbox.push(mail); if (outbox.length > 50) outbox.shift(); return true; }
  try {
    if (status.mode === 'brevo-api') { await sendViaBrevo(mail); return true; }
    if (status.mode !== 'smtp') return false;
    transport ||= nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      // A blocked port times out instead of failing; give up quickly instead of hanging the request.
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: MAIL_TIMEOUT_MS,
    });
    await transport.sendMail(mail);
    return true;
  } catch (error) {
    console.error(`Email failed (${status.mode}):`, error.message);
    return false;
  }
}

/** Site owners (OWNER_EMAILS, comma separated) get ADMIN on sign-up and receive activity alerts. */
export const ownerEmails = () => (process.env.OWNER_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
export const isOwnerEmail = (email) => ownerEmails().includes(String(email).toLowerCase());
const ALERT_GAP_MS = 24 * 3600_000;

/** Emails every owner about activity on the site. Never throws. */
export async function alertOwners(subject, lines) {
  const to = ownerEmails();
  if (!to.length) return false;
  const text = `${lines.join('\n')}\n\nTime: ${new Date().toISOString()}\nSite: ${config.clientOrigin}\nManage users: ${config.clientOrigin}/users`;
  try { return await sendMail({ to: to.join(', '), subject: `QASaathi owner alert: ${subject}`, text }); } catch { return false; }
}

/** Called after a successful login: records it and alerts owners when someone else returns (at most once a day per user). */
export async function recordLogin(user) {
  const now = new Date();
  // Atomic check-and-set: of two logins at the same moment, only one can claim the daily alert.
  const claimed = isOwnerEmail(user.email) ? 0 : (await prisma.user.updateMany({
    where: { id: user.id, OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: new Date(now.getTime() - ALERT_GAP_MS) } }] },
    data: { lastLoginAt: now },
  })).count;
  const updated = await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: now, loginCount: { increment: 1 } } });
  if (claimed) await alertOwners(`${user.name} is using QASaathi`, [`${user.name} <${user.email}> logged in.`, `Role: ${user.role}`, `Logins so far: ${updated.loginCount}`]);
}

/** Never notifies people about their own actions. Email failures never break the action that triggered them. */
export async function notify({ userId, actorId, type, message, link }) {
  if (!userId || userId === actorId) return;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    await prisma.notification.create({ data: { userId, type, message, link } });
    if (prefsOf(user).email[type]) {
      sendMail({ to: user.email, subject: `QASaathi: ${message}`, text: `${message}\n\n${link ? `Open: ${config.clientOrigin}${link}\n\n` : ''}Change which emails you get in Settings → Notifications.` });
    }
  } catch (error) {
    console.error('Notification failed:', error.message);
  }
}
