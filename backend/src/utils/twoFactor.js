// Two-step login: codes of an authenticator app (RFC 6238: SHA-1, 6 digits, 30 seconds) and one-time recovery codes.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from './http.js';
import { decrypt } from './secrets.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const toBase32 = (bytes) => { let bits = ''; for (const b of bytes) bits += b.toString(2).padStart(8, '0'); return bits.match(/.{1,5}/g).map((c) => LETTERS[parseInt(c.padEnd(5, '0'), 2)]).join(''); };
export const fromBase32 = (text) => { let bits = ''; for (const c of text) bits += LETTERS.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2))); };

export const newSecret = () => toBase32(crypto.randomBytes(20));
export const otpAddress = (email, secret) => `otpauth://totp/${encodeURIComponent(`QASaathi:${email}`)}?secret=${secret}&issuer=QASaathi`;
export const stepAt = (ms = Date.now()) => Math.floor(ms / 30_000);
export function codeFor(secret, step) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const hash = (code) => crypto.createHash('sha256').update(code.toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');
/** Ten codes of 50 random bits: too many to guess, so a plain hash is enough. */
export function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => toBase32(crypto.randomBytes(7)).slice(0, 10).toLowerCase().replace(/^(.{5})/, '$1-'));
  return { codes, hashes: codes.map(hash) };
}

const LIMIT = 10; const WINDOW = 15 * 60_000;
const wrong = new Map(); // user id → times of wrong codes, so one account cannot be guessed from many addresses

/** 'code', 'recovery' or null. Each code works once, also when two requests arrive together. */
export async function checkSecondStep(user, given) {
  const recent = (wrong.get(user.id) || []).filter((t) => t > Date.now() - WINDOW);
  if (recent.length >= LIMIT) throw new HttpError(429, 'Too many wrong codes for this account. Try again in 15 minutes');
  const text = given.replace(/\s/g, '');
  if (/^\d{6}$/.test(text) && user.twoFactorSecret) {
    const secret = decrypt(user.twoFactorSecret);
    const now = stepAt();
    // One step early or late is fine: clocks differ a little.
    for (const step of secret ? [now, now - 1, now + 1] : []) {
      if (!crypto.timingSafeEqual(Buffer.from(codeFor(secret, step)), Buffer.from(text))) continue;
      const { count } = await prisma.user.updateMany({ where: { id: user.id, twoFactorStep: { lt: step } }, data: { twoFactorStep: step } });
      if (count) { wrong.delete(user.id); return 'code'; }
    }
  } else if (user.twoFactorOn && user.recoveryCodes.includes(hash(text))) {
    const rest = user.recoveryCodes.filter((h) => h !== hash(text));
    const { count } = await prisma.user.updateMany({ where: { id: user.id, recoveryCodes: { equals: user.recoveryCodes } }, data: { recoveryCodes: rest } });
    if (count) { wrong.delete(user.id); return 'recovery'; }
  }
  wrong.set(user.id, [...recent, Date.now()]);
  return null;
}

// Between the two steps the browser holds a short-lived ticket. It opens nothing by itself.
export const TICKET = 'tp_step';
export const sendTicket = (res, user) => res.cookie(TICKET, jwt.sign({ sub: user.id, ver: user.tokenVersion, use: 'second-step' }, config.jwtSecret, { expiresIn: '10m' }), { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 600_000 });
export async function readTicket(req) {
  try {
    const t = jwt.verify(req.cookies?.[TICKET] || '', config.jwtSecret, { algorithms: ['HS256'] });
    const user = t.use === 'second-step' && await prisma.user.findUnique({ where: { id: t.sub } });
    if (user && user.tokenVersion === t.ver && user.twoFactorOn) return user;
  } catch { /* too old or changed */ }
  throw new HttpError(401, 'This took too long. Log in again');
}
