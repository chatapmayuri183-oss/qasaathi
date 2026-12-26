// Finds the most relevant chunks in a project's documents for a question.
import { prisma } from '../db.js';
import { embed } from './embeddings.js';
import { rank } from './search.js';

export async function retrieve(projectId, query, { documentIds, limit = 6 } = {}) {
  const chunks = await prisma.documentChunk.findMany({
    where: { projectId, document: { status: 'READY' }, ...(documentIds?.length && { documentId: { in: documentIds } }) },
    select: { id: true, documentId: true, index: true, page: true, heading: true, text: true, embedding: true, document: { select: { name: true } } },
    take: 5000,
  });
  if (!chunks.length) return { results: [], searched: 0, method: 'none' };
  let queryEmbedding = null;
  if (chunks.some((c) => c.embedding.length)) {
    try { queryEmbedding = (await embed([query], 'query'))?.vectors[0] || null; } catch { queryEmbedding = null; } // fall back to keywords
  }
  const results = rank(chunks, query, { limit, queryEmbedding }).map(({ embedding, document, ...c }) => ({ ...c, documentName: document.name }));
  return { results, searched: chunks.length, method: results[0]?.method || (queryEmbedding ? 'hybrid' : 'keyword') };
}

export const sourcesBlock = (results) => results.map((r, i) =>
  `[${i + 1}] ${r.documentName}${r.page ? `, page ${r.page}` : ''}${r.heading ? `, section "${r.heading}"` : ''}:\n${r.text}`).join('\n\n');

export const sourcesMeta = (results) => results.map((r, i) => ({
  n: i + 1, documentId: r.documentId, documentName: r.documentName, page: r.page, heading: r.heading, score: r.score, excerpt: r.text.slice(0, 400),
}));
