// Pulls plain text out of uploaded documents, page by page where the format has pages.
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export const DOC_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
};

export function detectDocType(buffer, fileName) {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (ext === 'docx' && buffer[0] === 0x50 && buffer[1] === 0x4b) return 'docx'; // ZIP container
  if ((ext === 'txt' || ext === 'md' || ext === 'markdown') && !buffer.includes(0)) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(buffer); return ext === 'txt' ? 'txt' : 'md'; } catch { return null; }
  }
  return null;
}

/** Returns [{ page, text }]. page is null for formats without pages. */
export async function extractPages(buffer, kind) {
  if (kind === 'pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    return text.map((t, i) => ({ page: i + 1, text: t }));
  }
  if (kind === 'docx') {
    const { value } = await mammoth.extractRawText({ buffer });
    return [{ page: null, text: value }];
  }
  return [{ page: null, text: buffer.toString('utf8').replace(/^\uFEFF/, '') }];
}
