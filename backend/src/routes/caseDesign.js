// Shared steps and custom fields: what a team sets up once for all its test cases and bugs.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { FIELD_TYPES, keepVersion, sharedToken } from '../utils/caseContent.js';
import { HttpError, ok, parse } from '../utils/http.js';

export const sharedSteps = Router({ mergeParams: true });
const schema = z.object({
  name: z.string().trim().min(2).max(100),
  steps: z.array(z.string().trim().min(1).max(1000).refine((s) => !s.startsWith('@shared:'), 'shared steps cannot contain other shared steps')).min(1, 'add at least one step').max(50),
  stepExpected: z.array(z.string().trim().max(1000)).max(50).default([]),
});
const find = async (req) => {
  const found = await prisma.sharedStep.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!found) throw new HttpError(404, 'Shared steps not found');
  return found;
};
const usedBy = (projectId, id) => ({ projectId, steps: { array_contains: [sharedToken(id)] } });
const freeName = async (req, name, id) => {
  if (await prisma.sharedStep.findFirst({ where: { projectId: req.project.id, name: { equals: name, mode: 'insensitive' }, ...(id && { id: { not: id } }) } })) throw new HttpError(409, `There are already shared steps called "${name}"`);
};

sharedSteps.get('/', async (req, res) => {
  const list = await prisma.sharedStep.findMany({ where: { projectId: req.project.id }, orderBy: { name: 'asc' } });
  const used = await Promise.all(list.map((s) => prisma.testCase.count({ where: { ...usedBy(req.project.id, s.id), archivedAt: null } })));
  ok(res, list.map((s, i) => ({ ...s, used: used[i] })));
});

sharedSteps.post('/', async (req, res) => {
  const data = parse(schema, req.body);
  await freeName(req, data.name);
  const saved = await prisma.sharedStep.create({ data: { ...data, projectId: req.project.id } });
  await logActivity(prisma, req, `Added the shared steps "${saved.name}"`);
  ok(res, { ...saved, used: 0 }, 'Shared steps saved', 201);
});

/** Every test case that uses these steps changes with them, and gets a new version. */
sharedSteps.put('/:id', async (req, res) => {
  const old = await find(req);
  const data = parse(schema, req.body);
  await freeName(req, data.name, old.id);
  const changed = JSON.stringify([old.steps, old.stepExpected]) !== JSON.stringify([data.steps, data.stepExpected]);
  const count = await prisma.$transaction(async (tx) => {
    const cases = changed ? await tx.testCase.findMany({ where: usedBy(req.project.id, old.id) }) : [];
    for (const tc of cases) await keepVersion(tx, tc, tc.createdById, '', tc.updatedAt);
    await tx.sharedStep.update({ where: { id: old.id }, data });
    for (const tc of cases) {
      const updated = await tx.testCase.update({ where: { id: tc.id }, data: { version: { increment: 1 }, ...(req.project.reviewCases && tc.reviewState === 'APPROVED' && { reviewState: null, reviewerId: null }) } });
      await keepVersion(tx, updated, req.user.id, `The shared steps "${data.name}" changed`);
    }
    return cases.length;
  }, { timeout: 60_000 });
  await logActivity(prisma, req, `Changed the shared steps "${data.name}"${count ? `, used by ${count} test cases` : ''}`);
  ok(res, { changedCases: count }, count ? `Saved. ${count} test cases now use the new steps` : 'Saved');
});

/** The test cases keep their steps: they get their own copy. */
sharedSteps.delete('/:id', async (req, res) => {
  const old = await find(req);
  const cases = await prisma.testCase.findMany({ where: usedBy(req.project.id, old.id) });
  await prisma.$transaction(async (tx) => {
    for (const tc of cases) {
      const steps = []; const stepExpected = [];
      tc.steps.forEach((s, i) => {
        if (s === sharedToken(old.id)) old.steps.forEach((text, n) => { steps.push(text); stepExpected.push(old.stepExpected[n] || ''); });
        else { steps.push(s); stepExpected.push(tc.stepExpected[i] || ''); }
      });
      // The text of the test does not change, so neither its version nor its approval does.
      await tx.testCase.update({ where: { id: tc.id }, data: { steps, stepExpected } });
    }
    await tx.sharedStep.delete({ where: { id: old.id } });
  }, { timeout: 60_000 });
  await logActivity(prisma, req, `Deleted the shared steps "${old.name}"`);
  ok(res, { copiedTo: cases.length }, cases.length ? `Deleted. ${cases.length} test cases got their own copy of the steps` : 'Deleted');
});

export const customFields = Router({ mergeParams: true });
const fieldSchema = z.object({
  name: z.string().trim().min(2).max(60), required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
});
const checkField = async (req, data, entity, type, id) => {
  if (type === 'SELECT' && !data.options.length) throw new HttpError(400, 'Add at least one choice for the list');
  if (new Set(data.options).size !== data.options.length) throw new HttpError(400, 'Two choices are the same');
  if (await prisma.customField.findFirst({ where: { projectId: req.project.id, entity, name: { equals: data.name, mode: 'insensitive' }, ...(id && { id: { not: id } }) } })) throw new HttpError(409, `There is already a field called "${data.name}"`);
};
const findField = async (req) => {
  const found = await prisma.customField.findFirst({ where: { id: req.params.id, projectId: req.project.id } });
  if (!found) throw new HttpError(404, 'Field not found');
  return found;
};

customFields.get('/', async (req, res) => ok(res, await prisma.customField.findMany({ where: { projectId: req.project.id }, orderBy: [{ entity: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }] })));

customFields.post('/', async (req, res) => {
  ownerOrAdmin(req);
  const data = parse(fieldSchema.extend({ entity: z.enum(['CASE', 'BUG']), type: z.enum(FIELD_TYPES) }), req.body);
  await checkField(req, data, data.entity, data.type);
  const count = await prisma.customField.count({ where: { projectId: req.project.id, entity: data.entity } });
  if (count >= 20) throw new HttpError(409, 'At most 20 fields of your own');
  const saved = await prisma.customField.create({ data: { ...data, position: count, projectId: req.project.id } });
  await logActivity(prisma, req, `Added the field "${saved.name}" to ${saved.entity === 'CASE' ? 'test cases' : 'bugs'}`);
  ok(res, saved, 'Field added', 201);
});

// The type stays as it was: values already filled in must keep their meaning.
customFields.patch('/:id', async (req, res) => {
  ownerOrAdmin(req);
  const old = await findField(req);
  const data = { name: old.name, required: old.required, options: old.options, ...parse(z.object({ name: fieldSchema.shape.name, required: z.boolean(), options: z.array(z.string().trim().min(1).max(80)).max(50) }).partial(), req.body) };
  await checkField(req, data, old.entity, old.type, old.id);
  ok(res, await prisma.customField.update({ where: { id: old.id }, data }), 'Field saved');
});

customFields.delete('/:id', async (req, res) => {
  ownerOrAdmin(req);
  const old = await findField(req);
  await prisma.customField.delete({ where: { id: old.id } });
  await logActivity(prisma, req, `Removed the field "${old.name}"`);
  ok(res, null, 'Field removed');
});
