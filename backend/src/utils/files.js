// Decides what an uploaded file really is from its first bytes, not from its name or the browser's claim.
// Only types that are safe to store and show are accepted (no SVG/HTML, which could run scripts).
const SIGNATURES = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
];
const TEXT_EXTENSIONS = { txt: 'text/plain', log: 'text/plain', csv: 'text/csv', json: 'application/json', md: 'text/markdown', har: 'application/json', xml: 'text/plain' };

export function detectType(buffer, fileName) {
  for (const [type, bytes] of SIGNATURES) if (bytes.every((b, i) => buffer[i] === b)) return type;
  if (buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (TEXT_EXTENSIONS[ext] && !buffer.includes(0)) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(buffer); return TEXT_EXTENSIONS[ext]; } catch { return null; }
  }
  return null;
}

export const safeFileName = (name) => (name || 'file').replace(/[^\w.\- ()]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'file';
