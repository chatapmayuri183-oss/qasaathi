// Splits text into overlapping chunks of roughly CHUNK_SIZE characters, keeping page numbers and the nearest Markdown heading.
const CHUNK_SIZE = 900;
const OVERLAP = 150;

export function chunkPages(pages, { size = CHUNK_SIZE, overlap = OVERLAP } = {}) {
  const chunks = [];
  for (const { page, text } of pages) {
    let heading = null;
    let buffer = '';
    const flush = () => {
      const t = buffer.trim();
      if (t.length >= 20) chunks.push({ page, heading, text: t });
      // Carry the end of this chunk into the next one so sentences on the border are not lost.
      const tail = buffer.slice(-overlap);
      const cut = tail.search(/[.!?]\s/);
      buffer = cut >= 0 ? tail.slice(cut + 2) : '';
    };
    const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
    for (const paragraph of paragraphs) {
      const h = paragraph.match(/^#{1,6}\s+(.+)$/m);
      if (h && paragraph.startsWith('#')) {
        // A new section starts a new chunk, so every chunk carries the heading it really belongs to.
        if (buffer.trim().length >= 20) chunks.push({ page, heading, text: buffer.trim() });
        buffer = '';
        heading = h[1].slice(0, 120);
      }
      if (buffer.length + paragraph.length + 2 > size && buffer.trim().length > overlap) flush();
      if (paragraph.length > size) {
        // A very long paragraph is split on sentence boundaries.
        for (const sentence of paragraph.match(/[^.!?]+[.!?]*\s*/g) || [paragraph]) {
          if (buffer.length + sentence.length > size && buffer.trim().length > overlap) flush();
          buffer += sentence.length > size * 1.5 ? `${sentence.slice(0, size)} ` : sentence;
        }
        buffer += '\n\n';
      } else {
        buffer += `${paragraph}\n\n`;
      }
    }
    if (buffer.trim().length >= 20) chunks.push({ page, heading, text: buffer.trim() });
  }
  return chunks;
}
