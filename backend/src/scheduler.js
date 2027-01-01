// Starts scheduled work. Once a minute the server looks for schedules whose time has come.
import { prisma } from './db.js';
import { projectRole } from './middleware/auth.js';
import { notify } from './notify.js';
import { runCollection } from './routes/apitests.js';
import { startScript } from './routes/automation.js';
import { createRun } from './routes/runs.js';
import { finishSchedule } from './utils/scheduleResult.js';

export const validZone = (timezone) => { try { new Intl.DateTimeFormat('en', { timeZone: timezone }); return true; } catch { return false; } };
/** The wall clock of a time zone at a moment, written as if it were UTC. */
function wallClock(ms, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** The next time after `from`. Follows the time zone, also when its clocks change. */
export function nextRun({ days, time, timezone }, from = new Date()) {
  const [h, m] = time.split(':').map(Number);
  const today = new Date(wallClock(from.getTime(), timezone));
  for (let d = 0; d <= 8; d += 1) {
    const wall = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + d, h, m);
    if (!days.includes(new Date(wall).getUTCDay())) continue;
    let at = wall;
    for (let i = 0; i < 2; i += 1) at += wall - wallClock(at, timezone);
    if (at > from.getTime()) return new Date(at);
  }
  return null;
}

/** Does the work of one schedule, with the rights its creator has now. */
export async function runSchedule(schedule) {
  const [user, project] = await Promise.all([
    prisma.user.findUnique({ where: { id: schedule.createdById } }),
    prisma.project.findUnique({ where: { id: schedule.projectId }, include: { members: { where: { userId: schedule.createdById } } } }),
  ]);
  const { target } = schedule;
  try {
    if (project.status === 'ARCHIVED') throw new Error('the project is archived');
    if (user.role === 'VIEWER' || !['LEAD', 'TESTER'].includes(projectRole(user, project, project.members[0]))) throw new Error(`${user.name} can no longer run tests in this project`);
    const req = { user, project };
    if (schedule.kind === 'COLLECTION') {
      const run = await runCollection(req, { collection: target.collection, environmentId: target.environmentId || undefined });
      await finishSchedule(schedule.id, run.passed === run.total, `${run.passed} of ${run.total} requests passed`, '/api-testing');
    } else if (schedule.kind === 'SCRIPT') {
      await prisma.schedule.update({ where: { id: schedule.id }, data: { lastResult: 'STARTED', lastMessage: 'Running now' } });
      await startScript(req, target.scriptId, { scheduleId: schedule.id }); // the result arrives when the script ends
    } else {
      const date = new Intl.DateTimeFormat('en-GB', { timeZone: schedule.timezone, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
      const run = await createRun(req, { name: `${schedule.name} ${date}`.slice(0, 150), assigneeId: target.assigneeId || undefined, releaseId: target.releaseId || undefined, select: target.select || { mode: 'all' } });
      await prisma.schedule.update({ where: { id: schedule.id }, data: { lastResult: 'STARTED', lastMessage: `${run.code} is ready with ${run.total} ${run.total === 1 ? 'test' : 'tests'}` } });
      if (target.assigneeId !== user.id) await notify({ userId: user.id, type: 'runAssigned', message: `${run.code} "${run.name}" was started by your schedule`, link: `/test-runs/${run.code}` });
    }
  } catch (error) {
    await prisma.schedule.updateMany({ where: { id: schedule.id }, data: { lastResult: 'ERROR', lastMessage: String(error.message).slice(0, 500) } });
    await notify({ userId: schedule.createdById, type: 'scheduleFailed', message: `The scheduled run "${schedule.name}" did not start: ${String(error.message).slice(0, 300)}`, link: '/schedules' });
  }
}

let busy = false;
/** Starts everything that is due. A run missed while the server was asleep starts once, not once for every missed day. */
export async function runDue(now = new Date()) {
  if (busy) return 0;
  busy = true;
  let started = 0;
  try {
    for (const s of await prisma.schedule.findMany({ where: { enabled: true, nextRunAt: { lte: now } }, orderBy: { nextRunAt: 'asc' }, take: 50 })) {
      // Only one server can move the time forward, so nothing runs twice.
      const { count } = await prisma.schedule.updateMany({ where: { id: s.id, enabled: true, nextRunAt: s.nextRunAt }, data: { nextRunAt: nextRun(s, now), lastRunAt: now } });
      if (count) { started += 1; await runSchedule(s); }
    }
  } finally { busy = false; }
  return started;
}

export function startScheduler() {
  const tick = () => runDue().catch((e) => console.error('Scheduled runs:', e.message));
  setTimeout(tick, 5_000);
  setInterval(tick, 60_000).unref();
}
