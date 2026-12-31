import { Router } from 'express';
import { prisma } from '../db.js';
import { ok } from '../utils/http.js';
import { CLOSED_BUG } from '../utils/results.js';
import { loadRtm } from './requirements.js';
import { countsByRun } from './runs.js';

const router = Router({ mergeParams: true });
const TAKE = 5; // the newest few of each kind; the pages of the modules show the rest
const toMap = (rows, field) => Object.fromEntries(rows.map((r) => [r[field], r._count]));

/** Everything that belongs to one project, for its own page. */
router.get('/', async (req, res) => {
  const mine = { projectId: req.project.id };
  const active = { ...mine, archivedAt: null };
  const openBug = { ...active, status: { notIn: CLOSED_BUG } };
  // Conversations are private: only the person's own, and none whose first message failed.
  const chats = { ...mine, userId: req.user.id, messages: { some: {} } };
  const newest = { orderBy: { createdAt: 'desc' }, take: TAKE };
  const named = { id: true, name: true };
  const [rtm, statuses, cases, severities, bugs, releaseTotal, releases, runTotal, runs, sessionTotal, sessions, scheduleTotal, schedules, documentTotal, documents, chatTotal, chat,
    collections, collectionRuns, scriptTotal, scripts, perfTotal, perf, dataTotal, dataSets, activity] = await Promise.all([
    loadRtm(req.project.id),
    prisma.testCase.groupBy({ by: ['status'], where: active, _count: true }),
    prisma.testCase.findMany({ where: active, ...newest, select: { code: true, title: true, status: true, priority: true } }),
    prisma.bug.groupBy({ by: ['severity'], where: openBug, _count: true }),
    prisma.bug.findMany({ where: openBug, ...newest, orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }], select: { code: true, title: true, status: true, severity: true } }),
    prisma.release.count({ where: mine }),
    prisma.release.findMany({ where: mine, ...newest, select: { ...named, status: true, targetDate: true } }),
    prisma.testRun.count({ where: mine }),
    prisma.testRun.findMany({ where: mine, ...newest, select: { id: true, code: true, name: true, build: true, state: true } }),
    prisma.exploreSession.count({ where: mine }),
    prisma.exploreSession.findMany({ where: mine, ...newest, select: { code: true, charter: true, state: true } }),
    prisma.schedule.count({ where: mine }),
    prisma.schedule.findMany({ where: mine, ...newest, select: { ...named, enabled: true, nextRunAt: true } }),
    prisma.document.count({ where: mine }),
    prisma.document.findMany({ where: mine, ...newest, select: { ...named, status: true, pages: true, createdAt: true } }),
    prisma.chatSession.count({ where: chats }),
    prisma.chatSession.findMany({ where: chats, orderBy: { updatedAt: 'desc' }, take: TAKE, select: { id: true, title: true, updatedAt: true } }),
    prisma.apiRequest.groupBy({ by: ['collection'], where: mine, _count: true, orderBy: { collection: 'asc' } }),
    prisma.apiCollectionRun.findMany({ where: mine, distinct: ['collection'], orderBy: { createdAt: 'desc' }, select: { collection: true, total: true, passed: true, createdAt: true } }),
    prisma.automationScript.count({ where: mine }),
    prisma.automationScript.findMany({ where: mine, orderBy: { updatedAt: 'desc' }, take: TAKE, select: { ...named, runs: { orderBy: { createdAt: 'desc' }, take: 1, select: { state: true, createdAt: true } } } }),
    prisma.performanceRun.count({ where: mine }),
    prisma.performanceRun.findMany({ where: mine, ...newest, select: { ...named, state: true, createdAt: true } }),
    prisma.testDataSet.count({ where: mine }),
    prisma.testDataSet.findMany({ where: mine, ...newest, select: { ...named, count: true } }),
    prisma.activityLog.findMany({ where: mine, ...newest, take: 8, select: { id: true, message: true, createdAt: true, user: { select: { name: true } } } }),
  ]);
  const counts = await countsByRun(runs.map((r) => r.id));
  ok(res, {
    requirements: { ...rtm.summary, items: rtm.rows.slice(-TAKE).reverse().map((r) => ({ code: r.code, title: r.title, coverage: r.coverage, tests: r.testCases.length })) },
    testCases: { total: statuses.reduce((n, s) => n + s._count, 0), statuses: toMap(statuses, 'status'), items: cases },
    bugs: { open: severities.reduce((n, s) => n + s._count, 0), severities: toMap(severities, 'severity'), items: bugs },
    releases: { total: releaseTotal, items: releases },
    runs: { total: runTotal, items: runs.map((r) => ({ ...r, counts: counts[r.id] })) },
    sessions: { total: sessionTotal, items: sessions },
    schedules: { total: scheduleTotal, items: schedules },
    documents: { total: documentTotal, items: documents },
    conversations: { total: chatTotal, items: chat },
    collections: collections.map((c) => ({ name: c.collection, requests: c._count, lastRun: collectionRuns.find((r) => r.collection === c.collection) || null })),
    scripts: { total: scriptTotal, items: scripts.map(({ runs: [last], ...s }) => ({ ...s, lastRun: last || null })) },
    performance: { total: perfTotal, items: perf },
    dataSets: { total: dataTotal, items: dataSets },
    activity,
  });
});

export default router;
