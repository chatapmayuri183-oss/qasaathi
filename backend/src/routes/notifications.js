import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { NOTIFICATION_TYPES, mailStatus, prefsOf } from '../notify.js';
import { ok, parse } from '../utils/http.js';

const router = Router();

router.get('/', async (req, res) => {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 30 }),
    prisma.notification.count({ where: { userId: req.user.id, read: false } }),
  ]);
  ok(res, { items, unread });
});

router.post('/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string()).max(100).optional() }), req.body);
  await prisma.notification.updateMany({ where: { userId: req.user.id, ...(ids && { id: { in: ids } }) }, data: { read: true } });
  ok(res, null, 'Marked as read');
});

router.get('/preferences', (req, res) => ok(res, { prefs: prefsOf(req.user), types: NOTIFICATION_TYPES, mail: mailStatus() }));

router.put('/preferences', async (req, res) => {
  const { email } = parse(z.object({ email: z.object(Object.fromEntries(Object.keys(NOTIFICATION_TYPES).map((k) => [k, z.boolean()]))).partial() }), req.body);
  const prefs = { email: { ...prefsOf(req.user).email, ...email } };
  await prisma.user.update({ where: { id: req.user.id }, data: { notificationPrefs: prefs } });
  ok(res, prefs, 'Preferences saved');
});

export default router;
