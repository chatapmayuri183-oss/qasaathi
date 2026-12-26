import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity } from '../middleware/auth.js';
import { LOCALES, TYPES, boundaries, generateRows } from '../testdata/generators.js';
import { HttpError, ok, parse } from '../utils/http.js';

const router = Router({ mergeParams: true });
const config = z.object({
  fields: z.array(z.object({
    name: z.string().trim().min(1).max(50).regex(/^[A-Za-z_][\w ]*$/, 'letters, digits, spaces or _'),
    type: z.enum(Object.keys(TYPES)),
    variant: z.enum(['valid', 'invalid', 'mixed']).default('valid'),
    options: z.record(z.string(), z.union([z.string().max(500), z.number()])).optional(),
  })).min(1).max(30),
  count: z.number().int().min(1).max(1000),
  locale: z.enum(Object.keys(LOCALES)).default('en_IN'),
  seed: z.number().int().min(0).max(2_147_483_647).optional(),
});
const checkNames = (fields) => {
  const names = fields.map((f) => f.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new HttpError(400, 'Field names must be unique');
  if (names.some((n) => ['expected', 'invalidreason'].includes(n))) throw new HttpError(400, '"expected" and "invalidReason" are added automatically');
};
const seedOf = (seed) => seed ?? Math.floor(Math.random() * 2_147_483_647);

router.get('/types', (_req, res) => ok(res, {
  types: Object.entries(TYPES).map(([id, t]) => ({ id, label: t.label, options: t.options || [], canBeInvalid: !!t.invalid })),
  locales: Object.keys(LOCALES),
}));

router.post('/generate', (req, res) => {
  const data = parse(config, req.body);
  checkNames(data.fields);
  const seed = seedOf(data.seed);
  ok(res, { seed, rows: generateRows({ ...data, seed }) });
});

router.post('/boundaries', (req, res) => {
  const data = parse(z.object({
    kind: z.enum(['number', 'length']), min: z.number(), max: z.number(), step: z.number().positive().max(1_000_000).default(1),
  }).refine((d) => d.max >= d.min, 'max must be greater than or equal to min')
    .refine((d) => d.kind !== 'length' || (Number.isInteger(d.min) && d.min >= 0 && d.max <= 10_000), 'length must be 0 to 10000 whole numbers'), req.body);
  ok(res, boundaries(data));
});

router.get('/', async (req, res) => ok(res, await prisma.testDataSet.findMany({
  where: { projectId: req.project.id }, orderBy: { createdAt: 'desc' },
  select: { id: true, name: true, fields: true, locale: true, seed: true, count: true, createdAt: true, createdBy: { select: { name: true } } },
})));

// Saving regenerates from the seed on the server, so the stored rows always match the configuration.
router.post('/', async (req, res) => {
  const data = parse(config.extend({ name: z.string().trim().min(2).max(100), seed: z.number().int().min(0).max(2_147_483_647) }), req.body);
  checkNames(data.fields);
  const rows = generateRows(data);
  const set = await prisma.testDataSet.create({ data: { ...data, rows, projectId: req.project.id, createdById: req.user.id } });
  await logActivity(prisma, req, `Saved test data set "${set.name}" (${set.count} rows)`);
  ok(res, set, 'Data set saved', 201);
});

router.get('/:id', async (req, res) => {
  const set = await prisma.testDataSet.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!set) throw new HttpError(404, 'Data set not found');
  ok(res, set);
});

router.delete('/:id', async (req, res) => {
  const { count } = await prisma.testDataSet.deleteMany({ where: { id: req.params.id, projectId: req.project.id } });
  if (!count) throw new HttpError(404, 'Data set not found');
  ok(res, null, 'Data set deleted');
});

export default router;
