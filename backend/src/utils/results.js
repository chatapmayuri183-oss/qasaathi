// One place that records a test result, used by single executions and by test runs.
import { z } from 'zod';
import { logActivity } from '../middleware/auth.js';
import { prisma } from '../db.js';
import { HttpError } from './http.js';
import { expandSteps } from './caseContent.js';

export const CLOSED_BUG = ['VERIFIED', 'CLOSED'];

export const resultSchema = z.object({
  status: z.enum(['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED']),
  actualResult: z.string().max(5000).default(''),
  stepResults: z.array(z.enum(['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'])).max(500).default([]),
  rowResults: z.array(z.enum(['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'])).max(200).default([]),
  build: z.string().trim().max(100).optional(),
  environment: z.string().trim().max(100).optional(),
});

/** The parts of a test case that decide what was tested. Saved with every result. */
export const snapshotOf = (tc) => ({
  title: tc.title, preconditions: tc.preconditions, steps: tc.steps, stepExpected: tc.stepExpected || [], testData: tc.testData, expectedResult: tc.expectedResult,
  ...(tc.dataTable?.rows?.length && { dataTable: tc.dataTable }),
});

/** Saves a result, updates the test case (and the run item), and says which open bugs this result affects. */
export async function recordResult(req, stored, data, { run = null, item = null } = {}) {
  const [tc] = await expandSteps(req.project.id, [stored]);
  if (tc.archivedAt) throw new HttpError(409, `${tc.code} is archived. Restore it before running it`);
  if (data.status === 'PASSED' && data.stepResults.some((s) => s === 'FAILED' || s === 'BLOCKED')) {
    throw new HttpError(400, 'A test cannot pass while a step is failed or blocked');
  }
  if (data.status === 'PASSED' && data.rowResults.some((s) => s === 'FAILED' || s === 'BLOCKED')) {
    throw new HttpError(400, 'A test cannot pass while a data row is failed or blocked');
  }
  if (data.status === 'FAILED' && !data.actualResult.trim()) throw new HttpError(400, 'Record the actual result for a failed test');
  // Passing the whole test passes the steps nobody marked one by one, so a pass never shows "Not run" steps.
  const fill = (given) => (_, i) => (data.status === 'PASSED' && (given[i] || 'NOT_RUN') === 'NOT_RUN' ? 'PASSED' : given[i] || 'NOT_RUN');
  const stepResults = tc.steps.map(fill(data.stepResults));
  const rowResults = (tc.dataTable?.rows || []).map(fill(data.rowResults));
  const execution = await prisma.$transaction(async (tx) => {
    const saved = await tx.testExecution.create({ data: {
      status: data.status, actualResult: data.actualResult, stepResults, rowResults, testCaseId: tc.id, executedById: req.user.id,
      snapshot: snapshotOf(tc), caseVersion: tc.version, runId: run?.id ?? null,
      build: run ? run.build : data.build || '', environment: run ? run.environment : data.environment || req.project.environment,
    } });
    await tx.testCase.update({ where: { id: tc.id }, data: { status: data.status, actualResult: data.actualResult } });
    if (item) await tx.testRunItem.update({ where: { id: item.id }, data: { status: data.status } });
    return saved;
  });
  await logActivity(prisma, req, `Executed ${tc.code}: ${data.status}${run ? ` in ${run.code}` : ''}`);
  const openBugs = await prisma.bug.findMany({
    where: { testCaseId: tc.id, archivedAt: null, status: { notIn: CLOSED_BUG } },
    select: { id: true, code: true, title: true, status: true }, orderBy: { createdAt: 'desc' },
  });
  return { ...execution, openBugs };
}
