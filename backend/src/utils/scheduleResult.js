import { prisma } from '../db.js';
import { notify } from '../notify.js';

/** Notes how a scheduled run ended. Its owner hears about it only when it failed. */
export async function finishSchedule(id, passed, message, link) {
  const s = await prisma.schedule.findUnique({ where: { id } });
  if (!s) return; // deleted while it was running
  await prisma.schedule.update({ where: { id }, data: { lastResult: passed ? 'PASSED' : 'FAILED', lastMessage: message.slice(0, 500) } });
  if (!passed) await notify({ userId: s.createdById, type: 'scheduleFailed', message: `The scheduled run "${s.name}" failed: ${message}`, link });
}
