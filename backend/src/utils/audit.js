import { prisma } from '../db.js';

/** Keeps what happened to an account. A failure here never breaks the login or change itself. */
export async function audit(type, { userId = null, detail = '', byName = '' } = {}) {
  try { await prisma.auditEvent.create({ data: { type, userId, detail: detail.slice(0, 300), byName } }); } catch (error) { console.error('Account event was not saved:', error.message); }
}
