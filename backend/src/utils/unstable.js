// Tests whose automated result keeps switching between passed and failed. People stop trusting such tests, so they are named.
import { prisma } from '../db.js';

const LAST = 10; // how many automated results are looked at
const AT_LEAST = 5; // fewer results say nothing yet
const SWITCHES = 2; // passed, failed, passed again: at least two changes of mind

const find = (projectId, testCaseId) => prisma.$queryRaw`
  SELECT t.code, t.title, t.module, x.results, x.switches FROM (
    SELECT r."testCaseId", string_agg(CASE r.status WHEN 'PASSED' THEN 'P' ELSE 'F' END, '' ORDER BY r."executedAt", r.id) AS results,
      count(*) FILTER (WHERE r.before IS NOT NULL AND r.before <> r.status)::int AS switches
    FROM (
      SELECT e.id, e."testCaseId", e."executedAt", e.status::text AS status, lag(e.status::text) OVER (PARTITION BY e."testCaseId" ORDER BY e."executedAt", e.id) AS before
      FROM (
        SELECT e.id, e."testCaseId", e."executedAt", e.status, row_number() OVER (PARTITION BY e."testCaseId" ORDER BY e."executedAt" DESC, e.id DESC) AS n
        FROM "TestExecution" e JOIN "TestCase" c ON c.id = e."testCaseId"
        WHERE c."projectId" = ${projectId} AND c."archivedAt" IS NULL AND (${testCaseId}::text IS NULL OR c.id = ${testCaseId}) AND e.source::text <> 'MANUAL' AND e.status IN ('PASSED', 'FAILED')
      ) e WHERE e.n <= ${LAST}
    ) r GROUP BY r."testCaseId"
  ) x JOIN "TestCase" t ON t.id = x."testCaseId" WHERE x.switches >= ${SWITCHES} AND length(x.results) >= ${AT_LEAST} ORDER BY x.switches DESC, t.code LIMIT 20`;

/** [{ code, title, module, results: 'PFPPF', switches }], oldest result first. */
export const unstableTests = (projectId) => find(projectId, null);
export async function isUnstable(testCaseId) {
  const tc = await prisma.testCase.findUnique({ where: { id: testCaseId }, select: { projectId: true } });
  return (await find(tc.projectId, testCaseId))[0] || null;
}
