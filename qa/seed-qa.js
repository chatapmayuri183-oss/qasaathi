// Creates the local QA project "TestPilot QA" (key TPQA) from the QA run results.
// LOCAL ONLY: refuses to run in production or against a database that is not on this computer.
// Run from the project folder:  node --env-file=backend/.env qa/seed-qa.js
import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { chunkPages } from '../backend/src/rag/chunk.js';
import { generateRows } from '../backend/src/testdata/generators.js';

const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid');
if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)) {
  console.error(`Refusing to run: QA data is local only (database host "${url.hostname}").`);
  process.exit(1);
}

const prisma = new PrismaClient();
const dir = new URL('./', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
const runs = fs.readdirSync(new URL('results/', dir)).filter((f) => /^run-\d+\.json$/.test(f)).sort().map((f) => ({ name: f.replace('.json', ''), ...read(`results/${f}`) }));
const { defects } = read('results/defects.json');
const KEY = 'TPQA';

// Requirements of TestPilot itself, and the words that link checks to them.
const REQUIREMENTS = [
  ['Users can register, log in, log out and reset a forgotten password', 'Authentication', 'P0', ['login', 'password', 'register', 'reset', 'account', 'logs out']],
  ['Every project keeps its own data; non-members cannot see it', 'Projects', 'P0', ['project', 'scope', 'viewer']],
  ['Dashboard shows live totals, charts and recent activity', 'Dashboard', 'P1', ['dashboard']],
  ['Requirements with traceability matrix and coverage', 'Requirements', 'P1', ['requirement', 'traceability']],
  ['Test cases: create, run step by step, import/export, report bugs from failures', 'Test Cases', 'P0', ['test case', 'test cases']],
  ['Bug lifecycle with comments, attachments and notifications', 'Bug Management', 'P0', ['bug', 'notification']],
  ['API testing with assertions, environments and collection runs', 'API Testing', 'P1', ['api testing', 'api tester', 'environment', 'collection']],
  ['Playwright automation lab with reports and safety checks', 'Automation Lab', 'P1', ['automation', 'unsafe code']],
  ['Performance tests with live results and approved targets only', 'Performance Testing', 'P1', ['performance', 'load test']],
  ['Security lab and secure API (auth, CSRF, validation, headers)', 'Security', 'P0', ['security']],
  ['Test data generator with boundary values and saved data sets', 'Test Data Generator', 'P2', ['test data']],
  ['Documents: upload, search and ask with sources', 'Documents', 'P2', ['document', 'spec']],
  ['AI QA assistant generates test cases and documents', 'AI QA Assistant', 'P1', ['ai ', 'assistant']],
  ['Reports with period filter and Excel/CSV/PDF export', 'Reports', 'P2', ['report']],
  ['Every page works on phone, tablet, laptop and desktop', 'Responsive UI', 'P1', ['phone', 'tablet', 'laptop', 'menu', 'sidebar']],
  ['Light, dark and system themes; mandatory fields marked; accessible labels', 'UI / Accessibility', 'P2', ['theme', 'mandatory', 'documentation', 'api docs', 'settings', 'user management']],
  ['Pages load in under 2.5 s; API p95 under 300 ms; small bundle', 'Performance (non-functional)', 'P1', ['loads in', 'p95', 'bundle', 'second']],
];
const SUITES = { FUNC: 'Functional (end to end)', UI: 'UI / responsive / accessibility', API: 'API', PERF: 'Performance' };
const TYPE = { FUNC: 'FUNCTIONAL', UI: 'UI', API: 'FUNCTIONAL', PERF: 'REGRESSION' };

async function main() {
  const owner = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { createdAt: 'asc' } });
  if (!owner) throw new Error('No admin user found. Run "npm run seed -w backend" or register an owner first.');
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN' } });

  const old = await prisma.project.findUnique({ where: { key: KEY } });
  if (old) { await prisma.project.delete({ where: { id: old.id } }); console.log('Replaced the existing TPQA project.'); }

  const project = await prisma.project.create({ data: {
    key: KEY, name: 'TestPilot QA', type: 'Web', environment: 'Local',
    description: 'QA of TestPilot AI itself: requirements, test cases from the automated QA runs, defects with their lifecycle, test plan and summary report. Local only.',
    createdById: owner.id, members: { create: admins.map((u) => ({ userId: u.id })) },
  } });

  const suites = {};
  for (const [cat, name] of Object.entries(SUITES)) suites[cat] = await prisma.testSuite.create({ data: { projectId: project.id, name } });

  const reqs = [];
  for (const [i, [title, module, priority, words]] of REQUIREMENTS.entries()) {
    reqs.push({ words, row: await prisma.requirement.create({ data: { projectId: project.id, code: `${KEY}-REQ-${String(i + 1).padStart(3, '0')}`, title, module, priority, status: 'IMPLEMENTED', createdById: owner.id,
      acceptanceCriteria: 'Covered by the linked test cases; all must pass in the latest QA run.' } }) });
  }

  // One test case per check of the final run, with an execution for every run.
  const final = runs.at(-1);
  const cases = new Map();
  let n = 0;
  for (const c of final.checks) {
    n += 1;
    const lower = c.title.toLowerCase();
    const linked = reqs.filter((r) => r.words.some((w) => lower.includes(w)));
    const req = linked[0]?.row;
    const tc = await prisma.testCase.create({ data: {
      projectId: project.id, code: `${KEY}-TC-${String(n).padStart(3, '0')}`, title: c.title, module: req?.module || SUITES[c.category],
      description: `Automated check ${c.id}${c.file ? ` (${c.file})` : ''}.`, preconditions: 'App running locally (npm run dev) with demo data.',
      steps: c.category === 'FUNC' ? ['Run the Playwright end-to-end test', 'Follow the user flow in the browser', 'Check every expectation'] : ['Run the QA audit: npx playwright test -c qa/playwright.qa.config.js', 'Review every soft assertion'],
      expectedResult: 'All expectations pass.', priority: c.category === 'FUNC' ? 'P1' : 'P2', type: TYPE[c.category] || 'FUNCTIONAL', status: c.status === 'SKIPPED' ? 'SKIPPED' : c.status,
      actualResult: c.status === 'PASSED' ? 'Passed in the final run.' : (c.issues[0] || '').slice(0, 500), requirementRef: req?.code || '', suiteId: suites[c.category]?.id, createdById: owner.id,
      ...(linked.length && { requirements: { connect: linked.map((r) => ({ id: r.row.id })) } }),
    } });
    cases.set(c.title, tc);
    for (const r of runs) {
      const hit = r.checks.find((x) => x.title === c.title);
      if (!hit) continue;
      await prisma.testExecution.create({ data: { testCaseId: tc.id, status: hit.status === 'SKIPPED' ? 'SKIPPED' : hit.status, executedById: owner.id, executedAt: new Date(r.summary.at),
        actualResult: hit.status === 'PASSED' ? `${r.name}: passed` : `${r.name}: ${(hit.issues[0] || 'failed').slice(0, 400)}` } });
    }
  }

  // Defects, closed after the fix was verified, with the lifecycle written as comments.
  for (const [i, d] of defects.entries()) {
    const tc = [...cases.values()].find((t) => t.title === d.check) || [...cases.values()].find((t) => t.title.toLowerCase().includes(d.check.toLowerCase().split(':')[0]));
    const bug = await prisma.bug.create({ data: {
      projectId: project.id, code: `${KEY}-BUG-${String(i + 1).padStart(3, '0')}`, title: d.title, module: d.module, environment: d.foundIn.startsWith('Run') ? 'Local (QA run)' : 'Local / production',
      description: `${d.id} · found by ${d.foundBy} (${d.foundIn}).`, steps: d.steps, expectedResult: d.expected, actualResult: d.actual,
      severity: d.severity, priority: d.priority, status: 'CLOSED', assigneeId: owner.id, testCaseId: tc?.id, createdById: owner.id,
    } });
    const lifecycle = [`New → Assigned: ${d.id} logged from ${d.foundIn}.`, `In progress → Fixed: ${d.fix}`, `Retest → Verified: passed in ${d.verifiedIn}.`, 'Closed.'];
    for (const body of lifecycle) await prisma.bugComment.create({ data: { bugId: bug.id, authorId: owner.id, body } });
  }

  // Test documents (searchable by the AI assistant: "Ask your documents").
  for (const name of ['test-plan.md', 'test-summary-report.md']) {
    const text = fs.readFileSync(new URL(`docs/${name}`, dir), 'utf8');
    const chunks = chunkPages([{ page: 1, text }]);
    const doc = await prisma.document.create({ data: { projectId: project.id, name, mimeType: 'text/markdown', size: Buffer.byteLength(text), data: Buffer.from(text), status: 'READY',
      pages: 1, chunkCount: chunks.length, characters: text.length, uploadedById: owner.id } });
    await prisma.documentChunk.createMany({ data: chunks.map((c, index) => ({ documentId: doc.id, projectId: project.id, index, page: c.page, heading: c.heading, text: c.text, embedding: [] })) });
  }

  // Test data sets used by the tests.
  const sets = [
    ['Login credentials (valid and invalid)', [{ name: 'email', type: 'email', variant: 'mixed', options: {} }, { name: 'password', type: 'password', variant: 'mixed', options: {} }], 25],
    ['Signup users', [{ name: 'fullName', type: 'fullName', variant: 'valid', options: {} }, { name: 'email', type: 'email', variant: 'valid', options: {} }, { name: 'phone', type: 'phone', variant: 'valid', options: {} }], 25],
  ];
  for (const [i, [name, fields, count]] of sets.entries()) {
    const seed = 1000 + i;
    await prisma.testDataSet.create({ data: { projectId: project.id, name, fields, count, seed, locale: 'en_IN', rows: generateRows({ fields, count, seed }), createdById: owner.id } });
  }

  await prisma.project.update({ where: { id: project.id }, data: { tcCounter: n, bugCounter: defects.length, reqCounter: REQUIREMENTS.length } });
  await prisma.activityLog.create({ data: { projectId: project.id, userId: owner.id, message: `Imported QA results: ${n} test cases, ${defects.length} defects, ${runs.length} runs` } });
  console.log(`TPQA ready: ${REQUIREMENTS.length} requirements, ${n} test cases, ${runs.length} runs, ${defects.length} defects (closed), 2 documents, ${sets.length} data sets. Owner: ${owner.email}`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
