// A fake AI + embeddings server for tests (Groq/OpenAI chat format and Gemini batchEmbedContents).
import http from 'node:http';

export async function startFakeAi() {
  const state = { replies: [], calls: [], embedCalls: 0 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const json = JSON.parse(body || '{}');
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url.includes('batchEmbedContents')) {
        state.embedCalls += 1;
        // A toy embedding: 768 numbers from letter counts, enough to make similar texts similar.
        const vec = (t) => Array.from({ length: 768 }, (_, i) => (t.toLowerCase().split(String.fromCharCode(97 + (i % 26))).length - 1) + (i < 26 ? 0 : 0.001));
        return res.end(JSON.stringify({ embeddings: json.requests.map((r) => ({ values: vec(r.content.parts[0].text) })) }));
      }
      state.calls.push(json);
      const reply = state.replies.length ? state.replies.shift() : 'ok';
      res.end(JSON.stringify({ choices: [{ message: { content: reply } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { state, url, close: () => server.close() };
}

/** A tiny valid PDF with one line of text per page. */
export function makePdf(pages) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`];
  const fontId = 3 + pages.length * 2;
  pages.forEach((text, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`);
    const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
