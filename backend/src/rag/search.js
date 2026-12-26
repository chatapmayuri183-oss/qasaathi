// Retrieval: BM25 keyword ranking, optionally fused with embedding similarity (hybrid search).
const STOP = new Set('a an and are as at be but by can do does for from has have how i if in into is it its may must not of on or our should so that the their them then there these they this to was we were what when where which who why will with you your'.split(' '));

export function tokenize(text) {
  return (String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w)))
    .map((w) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

export function bm25(chunks, query, { k1 = 1.2, b = 0.75 } = {}) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length || !chunks.length) return chunks.map(() => 0);
  const docs = chunks.map((c) => tokenize(`${c.heading || ''} ${c.text}`));
  const avg = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;
  const df = Object.fromEntries(terms.map((t) => [t, docs.filter((d) => d.includes(t)).length]));
  return docs.map((d) => {
    const tf = {};
    for (const w of d) if (df[w] !== undefined) tf[w] = (tf[w] || 0) + 1;
    return terms.reduce((score, t) => {
      if (!tf[t]) return score;
      const idf = Math.log(1 + (chunks.length - df[t] + 0.5) / (df[t] + 0.5));
      return score + idf * ((tf[t] * (k1 + 1)) / (tf[t] + k1 * (1 - b + (b * d.length) / avg)));
    }, 0);
  });
}

export const cosine = (a, b) => {
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

/**
 * Ranks chunks for a query. With a query embedding, BM25 and cosine rankings are combined with
 * reciprocal rank fusion; without one, only keyword matches count (no match → empty result).
 */
export function rank(chunks, query, { limit = 6, queryEmbedding = null } = {}) {
  const keyword = bm25(chunks, query);
  const byKeyword = chunks.map((c, i) => ({ c, s: keyword[i] })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const useVectors = queryEmbedding && chunks.some((c) => c.embedding?.length === queryEmbedding.length);
  if (!useVectors) return byKeyword.slice(0, limit).map(({ c, s }) => ({ ...c, score: Math.round(s * 100) / 100, method: 'keyword' }));

  const byVector = chunks.filter((c) => c.embedding?.length === queryEmbedding.length)
    .map((c) => ({ c, s: cosine(queryEmbedding, c.embedding) })).filter((x) => x.s >= 0.3).sort((a, b) => b.s - a.s);
  const fused = new Map();
  byKeyword.forEach(({ c }, i) => fused.set(c.id, { c, s: 1 / (60 + i) }));
  byVector.forEach(({ c }, i) => { const e = fused.get(c.id) || { c, s: 0 }; e.s += 1 / (60 + i); fused.set(c.id, e); });
  return [...fused.values()].sort((a, b) => b.s - a.s).slice(0, limit).map(({ c, s }) => ({ ...c, score: Math.round(s * 10000) / 10000, method: 'hybrid' }));
}
