// Optional semantic embeddings. Without EMBEDDINGS_PROVIDER, search uses BM25 keywords only.
import { HttpError } from '../utils/http.js';

const env = (key, fallback = '') => process.env[key]?.trim() || fallback;
const BATCH = 50;

export function embeddingStatus() {
  const provider = env('EMBEDDINGS_PROVIDER').toLowerCase();
  if (provider === 'gemini') return env('GEMINI_API_KEY') ? { provider, model: env('GEMINI_EMBEDDING_MODEL', 'gemini-embedding-2') } : { provider: null, reason: 'GEMINI_API_KEY is not set' };
  if (provider === 'ollama') return { provider, model: env('OLLAMA_EMBEDDING_MODEL', 'nomic-embed-text') };
  return { provider: null, reason: provider ? `Unknown EMBEDDINGS_PROVIDER "${provider}"` : 'not configured' };
}

async function post(url, headers, body) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  } catch { throw new HttpError(503, 'Could not reach the embedding service'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(502, `Embedding service error (${res.status}): ${String(data?.error?.message || data?.error || '').slice(0, 150)}`);
  return data;
}

/** kind: 'document' | 'query' */
export async function embed(texts, kind, title = 'none') {
  const status = embeddingStatus();
  if (!status.provider) return null;
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    if (status.provider === 'gemini') {
      const base = env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta');
      const model = `models/${status.model}`;
      // gemini-embedding-2 takes the retrieval task as a text prefix.
      const prefix = (t) => (kind === 'query' ? `task: search result | query: ${t}` : `title: ${title} | text: ${t}`);
      const data = await post(`${base}/${model}:batchEmbedContents`, { 'x-goog-api-key': env('GEMINI_API_KEY') },
        { requests: batch.map((t) => ({ model, content: { parts: [{ text: prefix(t) }] }, outputDimensionality: 768 })) });
      out.push(...data.embeddings.map((e) => e.values));
    } else {
      const prefix = kind === 'query' ? 'search_query: ' : 'search_document: ';
      const data = await post(`${env('OLLAMA_URL', 'http://localhost:11434')}/api/embed`, {}, { model: status.model, input: batch.map((t) => prefix + t) });
      out.push(...data.embeddings);
    }
  }
  return { model: status.model, vectors: out };
}
