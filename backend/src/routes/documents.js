import express, { Router } from 'express';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { complete } from '../ai/providers.js';
import { DOC_TYPES, detectDocType, extractPages } from '../rag/extract.js';
import { chunkPages } from '../rag/chunk.js';
import { embed, embeddingStatus } from '../rag/embeddings.js';
import { retrieve } from '../rag/retrieve.js';
import { safeFileName } from '../utils/files.js';
import { HttpError, ok } from '../utils/http.js';

const router = Router({ mergeParams: true });
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_CHUNKS = 2000;
const listSelect = { id: true, name: true, mimeType: true, size: true, status: true, error: true, pages: true, chunkCount: true, characters: true,
  embeddingModel: true, embeddingError: true, createdAt: true, uploadedBy: { select: { name: true } }, requirements: { select: { code: true }, orderBy: { code: 'asc' } } };

router.get('/', async (req, res) => ok(res, {
  documents: await prisma.document.findMany({ where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' }, select: listSelect }),
  embeddings: embeddingStatus(),
}));

// Upload → detect type → extract text → chunk → (optional) embed → store. Done in the request so the result is immediate.
router.post('/', express.raw({ type: () => true, limit: MAX_BYTES }), async (req, res) => {
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!data.length) throw new HttpError(400, 'The file is empty');
  const name = safeFileName(decodeURIComponent(req.get('x-file-name') || 'document'));
  const kind = detectDocType(data, name);
  if (!kind) throw new HttpError(415, 'Upload a PDF, Word (.docx), text (.txt) or Markdown (.md) file');

  let chunks = [];
  let pages = 0;
  let error = null;
  try {
    const extracted = await extractPages(data, kind);
    pages = extracted.filter((p) => p.page).length;
    chunks = chunkPages(extracted).slice(0, MAX_CHUNKS);
    if (!chunks.length) error = 'No readable text found. Scanned PDFs (images of text) are not supported yet.';
  } catch (e) {
    error = `Could not read this file: ${String(e.message).slice(0, 150)}`;
  }

  let embeddingModel = null;
  let embeddingError = null;
  if (!error) {
    try {
      const result = await embed(chunks.map((c) => c.text), 'document', name);
      if (result) { embeddingModel = result.model; chunks = chunks.map((c, i) => ({ ...c, embedding: result.vectors[i] })); }
    } catch (e) { embeddingError = `${e.message}. Keyword search still works.`; }
  }

  const doc = await prisma.$transaction(async (tx) => {
    const created = await tx.document.create({ data: {
      projectId: req.project.id, uploadedById: req.user.id, name, mimeType: DOC_TYPES[kind], size: data.length, data,
      status: error ? 'FAILED' : 'READY', error, pages, chunkCount: chunks.length,
      characters: chunks.reduce((n, c) => n + c.text.length, 0), embeddingModel, embeddingError,
    }, select: listSelect });
    if (!error) {
      await tx.documentChunk.createMany({ data: chunks.map((c, index) => ({
        documentId: created.id, projectId: req.project.id, index, page: c.page, heading: c.heading, text: c.text, embedding: c.embedding || [],
      })) });
    }
    return created;
  }, { timeout: 60_000 });
  await logActivity(prisma, req, `Uploaded document "${name}"${error ? ' (could not be read)' : ` (${chunks.length} passages)`}`);
  ok(res, doc, error ? 'Uploaded, but the text could not be read' : 'Document ready', 201);
});

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) throw new HttpError(400, 'Type something to search for');
  ok(res, await retrieve(req.project.id, q, { limit: 8 }));
});

const findDoc = async (req, select = listSelect) => {
  const doc = await prisma.document.findFirst({ where: { id: req.params.id, projectId: req.project.id }, select });
  if (!doc) throw new HttpError(404, 'Document not found');
  return doc;
};

router.get('/:id', async (req, res) => {
  const doc = await findDoc(req);
  const chunks = await prisma.documentChunk.findMany({ where: { documentId: doc.id }, orderBy: { index: 'asc' }, select: { index: true, page: true, heading: true, text: true } });
  ok(res, { ...doc, chunks });
});

router.get('/:id/download', async (req, res) => {
  const doc = await findDoc(req, { name: true, mimeType: true, data: true });
  res.set({ 'Content-Type': doc.mimeType, 'Content-Disposition': `attachment; filename="${doc.name.replace(/"/g, '')}"` });
  res.send(Buffer.from(doc.data));
});

router.delete('/:id', async (req, res) => {
  const doc = await findDoc(req);
  await prisma.document.delete({ where: { id: doc.id } });
  await logActivity(prisma, req, `Deleted document "${doc.name}"`);
  ok(res, null, 'Document deleted');
});

// AI reads the document and proposes requirements; nothing is saved until the tester reviews them.
const MAX_CONTEXT = 16_000;
router.post('/:id/extract-requirements', async (req, res) => {
  const doc = await findDoc(req);
  if (doc.status !== 'READY') throw new HttpError(400, 'This document has no readable text');
  const chunks = await prisma.documentChunk.findMany({ where: { documentId: doc.id }, orderBy: { index: 'asc' }, select: { text: true, page: true } });
  let text = '';
  for (const c of chunks) { if (text.length > MAX_CONTEXT) break; text += `${c.page ? `[page ${c.page}] ` : ''}${c.text}\n\n`; }
  const truncated = text.length > MAX_CONTEXT;
  const system = `You are a senior business analyst and QA engineer. Extract the testable requirements from the document the user gives you.
Reply with ONLY a JSON object: {"requirements": [{"title": "short, testable statement", "description": "details from the document",
"acceptanceCriteria": "one criterion per line", "priority": "P0" | "P1" | "P2" | "P3", "module": "feature area"}]}.
Use only what the document says; do not invent features. Merge duplicates. Up to 40 requirements.`;
  const result = await complete({ system, json: true, messages: [{ role: 'user', content: `Document "${doc.name}":\n\n${text.slice(0, MAX_CONTEXT)}` }] });
  let list = [];
  try {
    const parsed = JSON.parse(result.text.replace(/^```(?:json)?\s*|```\s*$/g, ''));
    list = (parsed.requirements || []).slice(0, 40).map((r) => ({
      title: String(r.title || '').trim().slice(0, 200), description: String(r.description || '').slice(0, 10_000),
      acceptanceCriteria: (Array.isArray(r.acceptanceCriteria) ? r.acceptanceCriteria.join('\n') : String(r.acceptanceCriteria || '')).slice(0, 10_000),
      priority: /^P[0-3]$/.test(String(r.priority).toUpperCase()) ? String(r.priority).toUpperCase() : 'P2',
      module: String(r.module || '').slice(0, 100),
    })).filter((r) => r.title.length >= 3);
  } catch { /* handled below */ }
  if (!list.length) throw new HttpError(502, 'The AI did not return requirements in a usable format. Try again.');
  ok(res, { requirements: list, truncated, provider: result.provider, model: result.model });
});

export default router;
