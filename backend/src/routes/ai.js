import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { complete } from '../ai/providers.js';
import { JSON_RETRY, MODES, systemPrompt } from '../ai/prompts.js';
import { existingTitles, projectSnapshot } from '../ai/context.js';
import { retrieve, sourcesBlock, sourcesMeta } from '../rag/retrieve.js';
import { checkSuite, createCases } from './testcases.js';
import { parseTestCases, casesMarkdown } from '../ai/parseTestCases.js';

export { normalizeCase, parseTestCases } from '../ai/parseTestCases.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const limiter = rateLimit({ windowMs: 60_000, limit: 20, skip: () => config.isTest, keyGenerator: (req) => req.user.id,
  message: { success: false, message: 'Too many AI requests. Wait a minute and try again.' } });
const HISTORY = 10; // earlier messages sent along for context

// Each user sees only their own conversations.
const findSession = async (req) => {
  const session = await prisma.chatSession.findFirst({ where: { id: req.params.id, projectId: req.project.id, userId: req.user.id } });
  if (!session) throw new HttpError(404, 'Conversation not found');
  return session;
};

router.get('/sessions', async (req, res) => ok(res, await prisma.chatSession.findMany({
  // Conversations whose first message failed stay hidden.
  where: { projectId: req.project.id, userId: req.user.id, messages: { some: {} } }, orderBy: { updatedAt: 'desc' }, take: 50,
})));

router.post('/sessions', async (req, res) => ok(res, await prisma.chatSession.create({
  data: { projectId: req.project.id, userId: req.user.id },
}), 'Conversation started', 201));

router.get('/sessions/:id', async (req, res) => {
  const session = await findSession(req);
  const messages = await prisma.chatMessage.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: 'asc' } });
  ok(res, { ...session, messages });
});

router.delete('/sessions/:id', async (req, res) => {
  const session = await findSession(req);
  await prisma.chatSession.delete({ where: { id: session.id } });
  ok(res, null, 'Conversation deleted');
});

router.post('/sessions/:id/messages', limiter, async (req, res) => {
  const session = await findSession(req);
  const { content, mode, useProjectData, requirementId, documentIds, useDocuments } = parse(z.object({
    content: z.string().trim().min(1, 'Type a message').max(8000),
    mode: z.enum(MODES).default('chat'),
    useProjectData: z.boolean().default(true),
    requirementId: z.string().optional(), // generated test cases will be linked to this requirement when saved
    documentIds: z.array(z.string()).max(50).optional(), // limit document search to these (empty = all)
    useDocuments: z.boolean().default(false), // add document excerpts as context in the other modes
  }), req.body);
  const requirement = requirementId
    ? await prisma.requirement.findFirst({ where: { id: requirementId, projectId: req.project.id }, select: { id: true, code: true } })
    : null;
  if (requirementId && !requirement) throw new HttpError(400, 'Requirement not found in this project');

  const earlier = await prisma.chatMessage.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: 'desc' }, take: HISTORY });
  const messages = [...earlier.reverse().map((m) => ({ role: m.role, content: m.content })), { role: 'user', content }];
  // Live project data is read fresh for every message, so answers reflect the latest test cases and bugs.
  const extra = mode === 'documents' || !useProjectData ? {}
    : mode === 'testcases' ? { existing: await existingTitles(req.project.id) }
      : { snapshot: await projectSnapshot(req.project) };

  // Retrieval-augmented generation: find the most relevant document excerpts and give them to the model with numbers to cite.
  let sources = [];
  let retrievalMethod = null;
  if (mode === 'documents' || useDocuments) {
    const found = await retrieve(req.project.id, content, { documentIds, limit: mode === 'documents' ? 6 : 8 });
    sources = found.results;
    retrievalMethod = found.method;
    if (mode === 'documents' && !found.searched) throw new HttpError(400, 'Upload documents on the Documents page first.');
    if (mode === 'documents' && !sources.length) {
      // Nothing matched: say so instead of letting the model guess.
      const reply = 'I could not find anything about this in the uploaded documents. Try different words, check that the right documents are selected, or upload the document that covers it.';
      const [userMessage, assistantMessage] = await prisma.$transaction([
        prisma.chatMessage.create({ data: { sessionId: session.id, role: 'user', mode, content, meta: { useProjectData, documentIds } } }),
        prisma.chatMessage.create({ data: { sessionId: session.id, role: 'assistant', mode, content: reply, meta: { sources: [], retrieval: retrievalMethod, notFound: true }, createdAt: new Date(Date.now() + 1) } }),
        prisma.chatSession.update({ where: { id: session.id }, data: session.title === 'New chat' ? { title: content.replace(/\s+/g, ' ').slice(0, 60) } : { updatedAt: new Date() } }),
      ]);
      return ok(res, { userMessage, assistantMessage }, 'Answer received', 201);
    }
    if (sources.length) extra.sources = sourcesBlock(sources);
  }
  const system = systemPrompt(mode, req.project, extra);
  const askedAt = new Date();

  let result = await complete({ system, messages, json: mode === 'testcases' });
  let reply = result.text;
  let meta = { provider: result.provider, model: result.model, usage: result.usage, ...(sources.length && { sources: sourcesMeta(sources), retrieval: retrievalMethod }) };

  if (mode === 'testcases') {
    let parsed = parseTestCases(reply);
    if (!parsed) { // one automatic retry with a correction
      result = await complete({ system, json: true, messages: [...messages, { role: 'assistant', content: reply }, { role: 'user', content: JSON_RETRY }] });
      parsed = parseTestCases(result.text);
    }
    if (!parsed) throw new HttpError(502, 'The AI did not return test cases in a usable format. Try again or rephrase the request.');
    reply = casesMarkdown(parsed);
    meta = { ...meta, testCases: parsed.testCases, ...(requirement && { requirementId: requirement.id, requirementCode: requirement.code }) };
  }

  // Both messages are saved only after a successful answer, so a failed call leaves no half conversation.
  // Explicit times keep question-before-answer order even though both rows are written together.
  const answeredAt = new Date(Math.max(Date.now(), askedAt.getTime() + 1));
  const [userMessage, assistantMessage] = await prisma.$transaction([
    prisma.chatMessage.create({ data: { sessionId: session.id, role: 'user', mode, content, meta: { useProjectData }, createdAt: askedAt } }),
    prisma.chatMessage.create({ data: { sessionId: session.id, role: 'assistant', mode, content: reply, meta, createdAt: answeredAt } }),
    prisma.chatSession.update({
      where: { id: session.id },
      data: session.title === 'New chat' ? { title: content.replace(/\s+/g, ' ').slice(0, 60) } : { updatedAt: new Date() },
    }),
  ]);
  ok(res, { userMessage, assistantMessage }, 'Answer received', 201);
});

// Saves chosen generated test cases into the project. The cases come from the stored message, not the browser,
// and a message can be saved only once, so a double click cannot create duplicates.
router.post('/sessions/:id/messages/:messageId/save', async (req, res) => {
  const session = await findSession(req);
  const { indexes, suiteId } = parse(z.object({
    indexes: z.array(z.number().int().min(0)).min(1, 'Select at least one test case').max(50),
    suiteId: z.preprocess((v) => v || null, z.string().nullable()).optional(),
  }), req.body);
  const message = await prisma.chatMessage.findFirst({ where: { id: req.params.messageId, sessionId: session.id } });
  const cases = message?.meta?.testCases;
  if (!cases) throw new HttpError(404, 'No generated test cases found for this message');
  if (message.meta.savedCodes) throw new HttpError(409, 'These test cases were already saved');
  const savedIndexes = [...new Set(indexes)].filter((i) => i < cases.length);
  // Cases generated for a requirement carry its ID, which links them to it.
  const chosen = savedIndexes.map((i) => ({ ...cases[i], suiteId: suiteId || null, ...(message.meta.requirementCode && { requirementRef: message.meta.requirementCode }) }));
  if (!chosen.length) throw new HttpError(400, 'Select at least one test case');
  await checkSuite(req, suiteId);
  const created = await createCases(req, chosen, `Added ${chosen.length} test cases from the AI assistant`);
  const savedCodes = created.map((c) => c.code);
  await prisma.chatMessage.update({ where: { id: message.id }, data: { meta: { ...message.meta, savedCodes, savedIndexes } } });
  ok(res, { savedCodes, savedIndexes }, `Saved ${savedCodes.length} test cases`, 201);
});

export default router;
