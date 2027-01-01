// What a test case says: shared steps, data rows, custom fields and earlier versions.
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from './http.js';

// ---- shared steps ----
const TOKEN = /^@shared:([a-z0-9]{10,40})$/;
export const sharedToken = (id) => `@shared:${id}`;

/** Replaces every "@shared:<id>" step by the real steps. The stored form stays available as rawSteps and rawStepExpected. */
export async function expandSteps(projectId, cases, db = prisma) {
  const ids = [...new Set(cases.flatMap((c) => (c.steps || []).map((s) => TOKEN.exec(s)?.[1]).filter(Boolean)))];
  const found = new Map(ids.length ? (await db.sharedStep.findMany({ where: { projectId, id: { in: ids } } })).map((s) => [s.id, s]) : []);
  return cases.map((c) => {
    const steps = []; const stepExpected = []; const stepShared = [];
    (c.steps || []).forEach((s, i) => {
      const id = TOKEN.exec(s)?.[1];
      const shared = id && found.get(id);
      if (!id) { steps.push(s); stepExpected.push(c.stepExpected?.[i] || ''); stepShared.push(''); }
      else if (!shared) { steps.push('(These shared steps were deleted)'); stepExpected.push(''); stepShared.push(''); }
      else shared.steps.forEach((text, n) => { steps.push(text); stepExpected.push(shared.stepExpected[n] || ''); stepShared.push(shared.name); });
    });
    return { ...c, steps, stepExpected, stepShared, rawSteps: c.steps || [], rawStepExpected: c.stepExpected || [] };
  });
}

// ---- data rows ----
export const dataTableSchema = z.object({
  columns: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  rows: z.array(z.array(z.string().max(1000)).max(20)).max(200).default([]),
}).superRefine((t, ctx) => {
  if (new Set(t.columns.map((c) => c.toLowerCase())).size !== t.columns.length) ctx.addIssue({ code: 'custom', message: 'two columns have the same name' });
  if (t.rows.some((r) => r.length !== t.columns.length)) ctx.addIssue({ code: 'custom', message: 'every row needs a value for every column' });
});

// ---- versions ----
export const CONTENT = ['preconditions', 'steps', 'stepExpected', 'testData', 'dataTable', 'expectedResult'];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const contentChanged = (tc, data) => CONTENT.some((k) => data[k] !== undefined && !same(data[k], tc[k]));

/** Keeps one version: the stored text for restoring it, and the full steps for reading it later. */
export async function keepVersion(db, tc, userId, note = '', createdAt = undefined) {
  const [full] = await expandSteps(tc.projectId, [tc], db);
  const data = { title: tc.title, ...Object.fromEntries(CONTENT.map((k) => [k, tc[k]])), shown: { steps: full.steps, stepExpected: full.stepExpected } };
  await db.caseVersion.createMany({ skipDuplicates: true, data: [{ testCaseId: tc.id, version: tc.version, data, note: note.slice(0, 500), userId, ...(createdAt && { createdAt }) }] });
}

/** Changes a test case. When its content changes, the version goes up and both the old and the new text are kept. */
export async function changeCase(db, project, tc, data, userId, note = '') {
  const changed = contentChanged(tc, data);
  // Test cases from before versions existed get their first saved version here.
  if (changed) await keepVersion(db, tc, tc.createdById, '', tc.updatedAt);
  // An approval counts only for the text that was read.
  const review = changed && project.reviewCases && tc.reviewState === 'APPROVED' ? { reviewState: null, reviewerId: null } : {};
  const updated = await db.testCase.update({ where: { id: tc.id }, data: { ...data, ...review, ...(changed && { version: { increment: 1 }, recheck: '' }) } });
  if (changed) await keepVersion(db, updated, userId, note);
  return updated;
}

// ---- custom fields ----
export const FIELD_TYPES = ['TEXT', 'NUMBER', 'SELECT', 'CHECKBOX', 'DATE'];
export const customSchema = z.record(z.string(), z.any()).optional();

/** Checks the values against the project's own fields. Values of unknown fields are left out. */
export async function checkCustom(projectId, entity, values) {
  if (values === undefined) return undefined;
  const out = {};
  for (const f of await prisma.customField.findMany({ where: { projectId, entity } })) {
    const v = values[f.id];
    const bad = (why) => { throw new HttpError(400, `${f.name}: ${why}`); };
    if (f.type === 'CHECKBOX') { out[f.id] = v === true || v === 'true' || v === 'on'; continue; }
    if (v === undefined || v === null || String(v).trim() === '') { if (f.required) bad('fill in this field'); continue; }
    const text = String(v).trim();
    if (f.type === 'NUMBER') { const n = Number(text); if (!Number.isFinite(n)) bad('enter a number'); out[f.id] = n; }
    else if (f.type === 'SELECT') { if (!f.options.includes(text)) bad(`choose one of: ${f.options.join(', ')}`); out[f.id] = text; }
    else if (f.type === 'DATE') { if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) bad('enter a date'); out[f.id] = text; }
    else { if (text.length > 1000) bad('at most 1000 characters'); out[f.id] = text; }
  }
  return out;
}

/** The filter "?custom=<field id>:<value>" for lists. */
export function customFilter(query) {
  const m = typeof query === 'string' && /^([a-z0-9]{10,40}):(.{1,200})$/.exec(query);
  return m ? { custom: { path: [m[1]], equals: m[2] === 'true' ? true : m[2] } } : {};
}
