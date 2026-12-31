// Results that come from machines (API collections, the Automation Lab, a CI job) and count for test cases.
import { XMLParser } from 'fast-xml-parser';
import { prisma } from '../db.js';
import { HttpError } from './http.js';
import { snapshotOf } from './results.js';
import { expandSteps } from './caseContent.js';

export const MAX_TESTS = 5000;
export const SOURCES = { API: 'API collection', AUTOMATION: 'Automation Lab', CI: 'CI' };

const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const textOf = (v) => (v && typeof v === 'object' ? [v['@message'], v['#text']].filter(Boolean).join('\n') : String(v ?? '')).trim();

/** Reads a JUnit XML report: [{ name, group, status, message }]. Every common test tool can write this format. */
export function readJUnit(xml) {
  // A report never needs these, and they are how XML files attack a server.
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new HttpError(400, 'This file has a DOCTYPE, which is not allowed. Use a plain JUnit XML report');
  let root;
  try { root = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false }).parse(xml, true); }
  catch { throw new HttpError(400, 'This is not a valid XML file'); }
  if (!root || !('testsuites' in root || 'testsuite' in root)) throw new HttpError(400, 'This is not a JUnit report: it has no <testsuite>');
  const tests = [];
  const walk = (suite) => {
    if (!suite || typeof suite !== 'object') return;
    for (const t of list(suite.testcase)) {
      if (!t || typeof t !== 'object' || !t['@name']) continue;
      const problem = [...list(t.failure), ...list(t.error)];
      tests.push({
        name: String(t['@name']).trim().slice(0, 500), group: String(t['@classname'] || suite['@name'] || '').trim().slice(0, 200),
        status: problem.length ? 'FAILED' : 'skipped' in t ? 'SKIPPED' : 'PASSED',
        message: problem.map(textOf).join('\n\n').slice(0, 2000),
      });
      if (tests.length > MAX_TESTS) throw new HttpError(413, `A report can have at most ${MAX_TESTS} tests`);
    }
    list(suite.testsuite).forEach(walk);
  };
  list(root.testsuites).forEach(walk);
  list(root.testsuite).forEach(walk);
  if (!tests.length) throw new HttpError(400, 'This report has no tests in it');
  return tests;
}

const keyOf = (t) => (t.group ? `${t.group} › ${t.name}` : t.name);

/** Finds the test case of each test: an ID in its name (SHOP-TC-001), or a link someone made earlier. */
export async function matchTests(project, tests) {
  const idIn = (text) => text.match(new RegExp(`(?<![A-Z0-9])${project.key}-TC-\\d+(?!\\d)`, 'i'))?.[0].toUpperCase();
  const keyed = tests.map((t) => ({ ...t, key: keyOf(t), code: t.caseId ? null : idIn(t.name) || idIn(t.group || '') }));
  const [links, cases] = await Promise.all([
    prisma.testLink.findMany({ where: { projectId: project.id, name: { in: keyed.map((t) => t.key) } } }),
    prisma.testCase.findMany({ where: { projectId: project.id, archivedAt: null } }),
  ]);
  const linked = new Map(links.map((l) => [l.name, l.testCaseId]));
  const byId = new Map(cases.map((c) => [c.id, c]));
  const byCode = new Map(cases.map((c) => [c.code, c]));
  return keyed.map((t) => ({ ...t, testCase: byId.get(t.caseId) || byCode.get(t.code) || byId.get(linked.get(t.key)) || null }));
}

/** Test cases for tests that have none, so a team that starts with automation gets its list for free. */
async function createCases(tx, project, userId, tests) {
  const { tcCounter } = await tx.project.update({ where: { id: project.id }, data: { tcCounter: { increment: tests.length } } });
  const first = tcCounter - tests.length + 1;
  const made = await tx.testCase.createManyAndReturn({ data: tests.map((t, i) => ({
    projectId: project.id, createdById: userId, code: `${project.key}-TC-${String(first + i).padStart(3, '0')}`,
    title: t.name.slice(0, 200), module: (t.group || '').slice(0, 100), type: 'REGRESSION', description: 'Added from an automated test report.',
    expectedResult: 'The automated test passes', steps: [],
  })) });
  await tx.testLink.createMany({ skipDuplicates: true, data: tests.map((t, i) => ({ projectId: project.id, name: t.key, testCaseId: made[i].id })) });
  return made;
}

/**
 * Saves the results. A test case with several automated tests fails when one of them fails.
 * `run` is an open test run, or `newRun` describes one to create (closed at once, because nothing is left to do in it).
 */
export async function recordAutomated({ project, userId, tests, source, run = null, newRun = null, build = '', environment = '', createMissing = false }) {
  const matched = await matchTests(project, tests);
  return prisma.$transaction(async (tx) => {
    if (createMissing) {
      const unique = [...new Map(matched.filter((t) => !t.testCase).map((t) => [t.key, t])).values()];
      if (unique.length) {
        const made = await createCases(tx, project, userId, unique);
        const byKey = new Map(unique.map((t, i) => [t.key, made[i]]));
        for (const t of matched) t.testCase ||= byKey.get(t.key);
      }
    }
    const groups = new Map();
    for (const t of matched) if (t.testCase) groups.set(t.testCase.id, [...(groups.get(t.testCase.id) || []), t]);
    const full = new Map((await expandSteps(project.id, [...groups.values()].map((g) => g[0].testCase), tx)).map((c) => [c.id, c]));
    const results = [...groups.values()].map((group) => {
      const failed = group.filter((t) => t.status === 'FAILED');
      const status = failed.length ? 'FAILED' : group.some((t) => t.status === 'PASSED') ? 'PASSED' : 'SKIPPED';
      return { testCase: full.get(group[0].testCase.id), status, actualResult: failed.map((t) => `${t.name}: ${t.message || 'failed'}`).join('\n\n').slice(0, 5000) };
    });
    const unmatched = matched.filter((t) => !t.testCase).map(({ key, name, group, status }) => ({ key, name, group, status }));
    if (!results.length) return { run: null, results: [], unmatched };

    let target = run;
    if (!target && newRun) {
      const { runCounter } = await tx.project.update({ where: { id: project.id }, data: { runCounter: { increment: 1 } } });
      target = await tx.testRun.create({ data: { ...newRun, build, environment: environment || project.environment, projectId: project.id, createdById: userId, state: 'CLOSED', closedAt: new Date(), code: `${project.key}-RUN-${String(runCounter).padStart(3, '0')}` } });
      if (target.releaseId) await tx.release.updateMany({ where: { id: target.releaseId, status: 'PLANNED' }, data: { status: 'TESTING' } });
    }
    await tx.testExecution.createMany({ data: results.map((r) => ({
      testCaseId: r.testCase.id, status: r.status, actualResult: r.actualResult, source, executedById: userId, runId: target?.id ?? null,
      stepResults: r.testCase.steps.map(() => 'NOT_RUN'), snapshot: snapshotOf(r.testCase), caseVersion: r.testCase.version,
      build: target?.build || build, environment: target?.environment || environment || project.environment,
    })) });
    if (target) {
      const last = await tx.testRunItem.aggregate({ where: { runId: target.id }, _max: { position: true } });
      const start = (last._max.position ?? -1) + 1;
      await tx.testRunItem.createMany({ skipDuplicates: true, data: results.map((r, i) => ({ runId: target.id, testCaseId: r.testCase.id, code: r.testCase.code, title: r.testCase.title, position: start + i })) });
    }
    for (const status of ['PASSED', 'FAILED', 'SKIPPED']) {
      const ids = results.filter((r) => r.status === status).map((r) => r.testCase.id);
      if (!ids.length) continue;
      await tx.testCase.updateMany({ where: { id: { in: ids } }, data: { status, actualResult: '' } });
      if (target) await tx.testRunItem.updateMany({ where: { runId: target.id, testCaseId: { in: ids } }, data: { status } });
    }
    for (const r of results) if (r.actualResult) await tx.testCase.update({ where: { id: r.testCase.id }, data: { actualResult: r.actualResult } });
    const count = (s) => results.filter((r) => r.status === s).length;
    await tx.activityLog.create({ data: { projectId: project.id, userId, message: `${SOURCES[source]}: ${count('PASSED')} passed, ${count('FAILED')} failed, ${count('SKIPPED')} skipped${target ? ` in ${target.code}` : ''}` } });
    return { run: target && { id: target.id, code: target.code, name: target.name }, results: results.map((r) => ({ code: r.testCase.code, title: r.testCase.title, status: r.status })), unmatched };
  }, { timeout: 60_000 });
}

/** The open run that automated results should go into, or null. */
export async function openRun(projectId, idOrCode) {
  if (!idOrCode) return null;
  const run = await prisma.testRun.findFirst({ where: { projectId, OR: [{ id: idOrCode }, { code: idOrCode }] } });
  if (!run) throw new HttpError(404, 'Test run not found');
  if (run.state === 'CLOSED') throw new HttpError(409, `${run.code} is closed. Reopen it to add results`);
  return run;
}
