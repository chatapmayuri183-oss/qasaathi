// In-app notifications (always) plus optional email, following each user's preferences.
import nodemailer from 'nodemailer';
import { config } from './config.js';
import { prisma } from './db.js';

export const NOTIFICATION_TYPES = {
  bugAssigned: 'A bug is assigned to me',
  bugStatus: 'A bug I reported changes status',
  runFinished: 'My automation or performance run finishes',
  projectAdded: 'I am added to a project',
};
export const DEFAULT_PREFS = { email: { bugAssigned: true, bugStatus: true, runFinished: false, projectAdded: true } };
export const prefsOf = (user) => ({ email: { ...DEFAULT_PREFS.email, ...(user.notificationPrefs?.email || {}) } });

export const outbox = []; // last emails, kept in memory for tests and local debugging

let transport;
export function mailStatus() {
  if (process.env.MAIL_TRANSPORT === 'memory') return { configured: true, mode: 'memory' };
  return process.env.SMTP_HOST ? { configured: true, mode: 'smtp', host: process.env.SMTP_HOST } : { configured: false, mode: 'none' };
}

export async function sendMail({ to, subject, text }) {
  const status = mailStatus();
  const mail = { from: process.env.SMTP_FROM || 'TestPilot AI <no-reply@example.com>', to, subject, text };
  if (status.mode === 'memory') { outbox.push(mail); if (outbox.length > 50) outbox.shift(); return true; }
  if (status.mode !== 'smtp') return false;
  transport ||= nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  try { await transport.sendMail(mail); return true; } catch (error) { console.error('Email failed:', error.message); return false; }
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
  try { return await sendMail({ to: to.join(', '), subject: `TestPilot owner alert: ${subject}`, text }); } catch { return false; }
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
  if (claimed) await alertOwners(`${user.name} is using TestPilot`, [`${user.name} <${user.email}> logged in.`, `Role: ${user.role}`, `Logins so far: ${updated.loginCount}`]);
}

/** Never notifies people about their own actions. Email failures never break the action that triggered them. */
export async function notify({ userId, actorId, type, message, link }) {
  if (!userId || userId === actorId) return;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    await prisma.notification.create({ data: { userId, type, message, link } });
    if (prefsOf(user).email[type]) {
      await sendMail({ to: user.email, subject: `TestPilot: ${message}`, text: `${message}\n\n${link ? `Open: ${config.clientOrigin}${link}\n\n` : ''}Change which emails you get in Settings → Notifications.` });
    }
  } catch (error) {
    console.error('Notification failed:', error.message);
  }
}
