// Encrypts secret values (API tokens in environments) before they are stored. AES-256-GCM.
// The key comes from SECRETS_KEY, or from JWT_SECRET when SECRETS_KEY is not set.
// Changing that key makes previously stored secrets unreadable (they then show as empty and must be re-entered).
import crypto from 'node:crypto';
import { config } from '../config.js';

const key = () => crypto.createHash('sha256').update(`testpilot-secrets:${process.env.SECRETS_KEY || config.jwtSecret}`).digest();

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return `enc:v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${data.toString('base64')}`;
}

export function decrypt(value) {
  if (typeof value !== 'string' || !value.startsWith('enc:v1:')) return value ?? '';
  try {
    const [, , iv, tag, data] = value.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
