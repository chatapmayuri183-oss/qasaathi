// Questions about the testing itself: gaps, test cases that say the same, and old tests. The app finds most of them without AI.
// A person accepts or rejects each point, and nothing here changes a test case or decides about a release.
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { aiStatus, complete } from '../ai/providers.js';
import { projectSnapshot } from '../ai/context.js';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { loadRtm } from './requirements.js';

const router = Router({ mergeParams: true });
const limiter = rateLimit({ windowMs: 60_000, limit: 10, skip: () => config.isTest, keyGenerator: (req) => req.user.id, message: { success: false, message: 'Too many checks. Wait a minute and try again.' } });
const DAY = 86_400_000;
const OLD_DAYS = 90;
const NEW_DAYS = 14; // a new test case gets this long before "never run" is a question
const MOST = 30; // points of one kind, so the list stays readable
const UNHAPPY = ['NEGATIVE', 'BOUNDARY', 'EDGE'];
const KINDS = ['GAP', 'DUPLICATE', 'OLD'];

const wordsOf = (title) => new Set(title.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((w) => !['a', 'an', 'the', 'is', 'are', 'and', 'to', 'of', 'in', 'on', 'with', 'should', 'verify', 'check', 'that', 'user'].includes(w)) || []);
const alike = (a, b) => { let same = 0; for (const w of a) if (b.has(w)) same += 1; return same / (a.size + b.size - same); };

/** Everything that can be found by counting and comparing. */
async function findPoints(projectId) {
  const [cases, { rows }, missed] = await Promise.all([
    prisma.testCase.findMany({ where: { projectId, archivedAt: null }, orderBy: { code: 'asc' }, take: 2000,
      select: { code: true, title: true, module: true, type: true, createdAt: true, executions: { orderBy: { executedAt: 'desc' }, take: 1, select: { executedAt: true } } } }),
    loadRtm(projectId),
    prisma.bug.findMany({ where: { projectId, archivedAt: null, foundBy: 'CUSTOMER', testCaseId: null }, orderBy: { createdAt: 'desc' }, take: MOST, select: { code: true, title: true } }),
  ]);
  const points = [];
  const add = (kind, about, codes, text) => points.push({ kind, key: `${kind}:${about}`, codes, text });

  for (const r of rows.filter((x) => x.status !== 'OBSOLETE' && x.coverage === 'UNCOVERED').slice(0, MOST)) add('GAP', r.code, [r.code], `No test case checks “${r.title}”.`);
  for (const b of missed) add('GAP', b.code, [b.code], `A customer found “${b.title}”, and there is still no test case for it.`);
  const modules = new Map();
  for (const c of cases) if (c.module) modules.set(c.module, [...(modules.get(c.module) || []), c]);
  for (const [module, list] of modules) {
    if (list.length >= 3 && !list.some((c) => UNHAPPY.includes(c.type))) add('GAP', `module:${module}`, [], `“${module}” has ${list.length} test cases, but none for wrong input, limits or rare cases.`);
  }

  const seen = cases.map((c) => ({ ...c, words: wordsOf(c.title) })).filter((c) => c.words.size >= 2).slice(0, 1000);
  let doubles = 0;
  for (let i = 0; i < seen.length && doubles < MOST; i += 1) {
    for (let j = i + 1; j < seen.length && doubles < MOST; j += 1) {
      const [a, b] = [seen[i], seen[j]];
      if (Math.min(a.words.size, b.words.size) / Math.max(a.words.size, b.words.size) < 0.8) continue;
      if (alike(a.words, b.words) >= 0.8) { add('DUPLICATE', `${a.code}+${b.code}`, [a.code, b.code], `“${a.title}” and “${b.title}” look like the same test.`); doubles += 1; }
    }
  }

  const now = Date.now();
  const old = cases.map((c) => ({ ...c, last: c.executions[0]?.executedAt })).filter((c) => (c.last ? now - c.last > OLD_DAYS * DAY : now - c.createdAt > NEW_DAYS * DAY));
  for (const c of old.slice(0, MOST)) {
    add('OLD', c.code, [c.code], c.last ? `“${c.title}” was last run ${Math.floor((now - c.last) / DAY)} days ago. Is it still right?` : `“${c.title}” was never run. Is it still needed?`);
  }
  return points;
}

/** Risks that need judgement. Codes that do not exist in the project are dropped, so the AI cannot point at nothing. */
async function askAi(project, answered) {
  const system = `You are a careful senior QA lead who questions the testing of a project. From the PROJECT DATA below, name up to 8 important risks that no test case covers, test cases that repeat each other, or tests that look outdated.
Reply with ONLY a JSON object: {"points": [{"kind": "GAP" | "DUPLICATE" | "OLD", "text": "one or two short sentences in plain words: what is missing or wrong, and why it matters", "codes": ["IDs from the data this is about"]}]}.
Use only what the data shows. Do not say whether the release is ready; a person decides that.${answered.length ? `\nThe team already answered these, so do not repeat them:\n${answered.map((p) => `- ${p.text}`).join('\n')}` : ''}

${await projectSnapshot(project)}`;
  const { text } = await complete({ system, json: true, messages: [{ role: 'user', content: 'Question our testing.' }] });
  let list;
  try { list = JSON.parse(text.replace(/^```(?:json)?\s*|```\s*$/g, '')).points; } catch { /* handled below */ }
  if (!Array.isArray(list)) throw new HttpError(502, 'The AI did not answer in a usable form. Try again.');
  const codes = [...new Set(list.flatMap((p) => (Array.isArray(p?.codes) ? p.codes.map(String) : [])))];
  const where = { projectId: project.id, code: { in: codes } };
  const real = new Set((await Promise.all([prisma.testCase, prisma.requirement, prisma.bug].map((m) => m.findMany({ where, select: { code: true } })))).flat().map((x) => x.code));
  return list.filter((p) => KINDS.includes(p?.kind) && typeof p.text === 'string' && p.text.trim().length > 10).slice(0, 8).map((p) => {
    const words = p.text.trim().slice(0, 500);
    return { kind: p.kind, byAi: true, text: words, codes: (Array.isArray(p.codes) ? p.codes.map(String) : []).filter((c) => real.has(c)).slice(0, 6), key: `AI:${createHash('sha256').update(words.toLowerCase()).digest('hex').slice(0, 24)}` };
  });
}

const list = (projectId) => prisma.testingPoint.findMany({ where: { projectId }, orderBy: [{ byAi: 'desc' }, { kind: 'asc' }, { createdAt: 'asc' }, { key: 'asc' }], include: { decidedBy: { select: { name: true } } } });

router.get('/', async (req, res) => ok(res, { points: await list(req.project.id), ai: aiStatus().configured }));

router.post('/check', limiter, async (req, res) => {
  const { ai } = parse(z.object({ ai: z.boolean().default(false) }), req.body);
  const projectId = req.project.id;
  if (ai && !aiStatus().configured) throw new HttpError(400, 'The AI is not set up on this server. The check without AI still works.');
  const found = await findPoints(projectId);
  if (ai) found.push(...await askAi(req.project, await prisma.testingPoint.findMany({ where: { projectId, state: { not: 'OPEN' } }, orderBy: { decidedAt: 'desc' }, take: 20, select: { text: true } })));
  await prisma.$transaction([
    // An open point that is not found any more was solved. Answers stay.
    prisma.testingPoint.deleteMany({ where: { projectId, state: 'OPEN', key: { notIn: found.map((p) => p.key) }, ...(!ai && { byAi: false }) } }),
    prisma.testingPoint.createMany({ data: found.map((p) => ({ ...p, projectId })), skipDuplicates: true }),
  ]);
  const points = await list(projectId);
  const open = points.filter((p) => p.state === 'OPEN').length;
  await logActivity(prisma, req, `Looked for gaps in the testing: ${open} open point${open === 1 ? '' : 's'}`);
  ok(res, { points, ai: aiStatus().configured }, 'Checked');
});

router.patch('/:id', async (req, res) => {
  const { state, reason } = parse(z.object({ state: z.enum(['OPEN', 'ACCEPTED', 'REJECTED']), reason: z.string().trim().max(1000).default('') }), req.body);
  const point = await prisma.testingPoint.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!point) throw new HttpError(404, 'Point not found');
  if (state === 'REJECTED' && !reason) throw new HttpError(400, 'Write why this point does not matter');
  const updated = await prisma.testingPoint.update({ where: { id: point.id }, data: state === 'OPEN'
    ? { state, reason: '', decidedById: null, decidedAt: null } : { state, reason, decidedById: req.user.id, decidedAt: new Date() }, include: { decidedBy: { select: { name: true } } } });
  await logActivity(prisma, req, `${{ OPEN: 'Reopened', ACCEPTED: 'Accepted', REJECTED: 'Rejected' }[state]} a point about the testing: ${point.text.slice(0, 120)}`);
  ok(res, updated, 'Saved');
});

export default router;
