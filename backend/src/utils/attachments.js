// One way to receive and send files, used by bugs and by test results.
import express from 'express';
import { detectType, safeFileName } from './files.js';
import { HttpError } from './http.js';

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 10;
export const rawFile = express.raw({ type: () => true, limit: MAX_BYTES });
export const fileSelect = { id: true, fileName: true, mimeType: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } };

/** Checks an uploaded file by its real content, not its name. `existing` is how many files the item already has. */
export function readFile(req, existing, what) {
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!data.length) throw new HttpError(400, 'The file is empty');
  const fileName = safeFileName(decodeURIComponent(req.get('x-file-name') || 'file'));
  const mimeType = detectType(data, fileName);
  if (!mimeType) throw new HttpError(415, 'Allowed files: PNG, JPEG, GIF, WebP, PDF, and text files (.txt, .log, .csv, .json, .md, .har, .xml)');
  if (existing >= MAX_FILES) throw new HttpError(409, `${what} can have at most ${MAX_FILES} attachments`);
  return { fileName, mimeType, size: data.length, data };
}

export function sendFile(req, res, file) {
  if (!file) throw new HttpError(404, 'Attachment not found');
  const inline = file.mimeType.startsWith('image/') && req.query.download !== '1';
  res.set({
    'Content-Type': file.mimeType.startsWith('text/') ? `${file.mimeType}; charset=utf-8` : file.mimeType,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${file.fileName.replace(/"/g, '')}"`,
    'Cache-Control': 'private, max-age=300',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  });
  res.send(Buffer.from(file.data));
}
