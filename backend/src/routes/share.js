// Pages that open without an account, through a long secret link that can be switched off at any time.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, ok } from '../utils/http.js';
import { readiness } from '../utils/readiness.js';

const router = Router();
router.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest, message: { success: false, message: 'Too many requests, try again in a minute' } }));

router.get('/releases/:token', async (req, res) => {
  const release = /^[a-f0-9]{48}$/.test(req.params.token) && await prisma.release.findUnique({ where: { shareToken: req.params.token }, include: { project: { select: { key: true, name: true } } } });
  if (!release) throw new HttpError(404, 'This link does not work any more. Ask for a new one.');
  // No names of people, and no ids that open anything else.
  const { decidedBy, uncovered, release: { id, ...info }, ...rest } = await readiness(release);
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  ok(res, { ...rest, release: info, runs: rest.runs.map(({ id: _, ...r }) => r), project: release.project, generatedAt: new Date() });
});

export default router;
