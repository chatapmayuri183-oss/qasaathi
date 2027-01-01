// A small, made-up web shop that shows how the parts fit together. Created only when someone asks for it.
import crypto from 'node:crypto';
import { snapshotOf } from './results.js';

const REQUIREMENTS = [
  ['Customers can log in with email and password', 'Login', 'P0', 'APPROVED', 'A correct email and password opens the account page.\nAfter 5 wrong tries the account is locked for 15 minutes.'],
  ['Customers can pay by card', 'Checkout', 'P0', 'APPROVED', 'A paid order shows an order number.\nA declined card shows a clear message.'],
  ['Customers can search for products', 'Search', 'P1', 'IMPLEMENTED', 'Results appear in under 2 seconds.'],
  ['Customers can save a wish list', 'Account', 'P2', 'DRAFT', 'Products stay on the list after logging out.'],
];
// [title, folder, priority, type, requirement, steps with their expected results, expected result, result in the sample run]
const CASES = [
  ['Log in with a valid account', 'Login', 'P0', 'SMOKE', 0, [['Open the login page', 'The email and password boxes are shown'], ['Enter a valid email and password', ''], ['Press Log in', 'The account page opens']], 'The customer is logged in', 'PASSED'],
  ['Wrong password shows a clear message', 'Login', 'P1', 'NEGATIVE', 0, [['Open the login page', ''], ['Enter a valid email and a wrong password', ''], ['Press Log in', '“Wrong email or password” is shown']], 'The customer is not logged in', 'PASSED'],
  ['Account is locked after 5 wrong tries', 'Login', 'P1', 'BOUNDARY', 0, [['Enter a wrong password 5 times', 'The account is locked'], ['Enter the correct password', 'The lock message is shown']], 'The lock lasts 15 minutes', 'FAILED'],
  ['Pay for an order by card', 'Checkout', 'P0', 'SMOKE', 1, [['Add a product to the cart', 'The cart shows 1 product'], ['Pay with a valid test card', 'The order number is shown']], 'The order is paid once', 'PASSED'],
  ['Declined card keeps the cart', 'Checkout', 'P1', 'NEGATIVE', 1, [['Pay with a declined test card', '“Your card was declined” is shown'], ['Open the cart', 'The products are still there']], 'No order is created', 'BLOCKED'],
  ['Search finds a product by name', 'Search', 'P1', 'FUNCTIONAL', 2, [['Search for “blue mug”', 'The blue mug is in the results']], 'The right product is found', 'PASSED'],
  ['Search with no match', 'Search', 'P2', 'EDGE', 2, [['Search for “zzzz”', '“Nothing found” is shown']], 'A helpful empty page is shown', 'NOT_RUN'],
];

export async function createSample(tx, user) {
  const key = `SHOP${crypto.randomInt(36 ** 3).toString(36).padStart(3, '0').toUpperCase()}`;
  const by = { createdById: user.id };
  const code = (kind, n) => `${key}-${kind}-${String(n).padStart(3, '0')}`;
  const project = await tx.project.create({ data: {
    key, name: 'Sample web shop', description: 'A made-up project to try things out. Delete it whenever you like.', ...by, members: { create: { userId: user.id, role: 'LEAD' } },
    reqCounter: REQUIREMENTS.length, tcCounter: CASES.length, bugCounter: 1, runCounter: 1,
  } });
  const requirements = [];
  for (const [i, [title, module, priority, status, acceptanceCriteria]] of REQUIREMENTS.entries()) {
    requirements.push(await tx.requirement.create({ data: { projectId: project.id, code: code('REQ', i + 1), title, module, priority, risk: { P0: 'HIGH', P2: 'LOW' }[priority] || 'MEDIUM', status, acceptanceCriteria, ...by } }));
  }
  const suites = {};
  for (const name of new Set(CASES.map((c) => c[1]))) suites[name] = (await tx.testSuite.create({ data: { projectId: project.id, name } })).id;
  const release = await tx.release.create({ data: { projectId: project.id, name: '1.0', status: 'TESTING', targetDate: new Date(Date.now() + 7 * 86_400_000) } });
  const run = await tx.testRun.create({ data: { projectId: project.id, code: code('RUN', 1), name: 'Release 1.0, first round', build: '1.0.3', environment: 'QA', releaseId: release.id, ...by } });
  for (const [i, [title, module, priority, type, req, steps, expectedResult, status]] of CASES.entries()) {
    const actualResult = { FAILED: 'The account was not locked: the correct password still worked after 5 wrong tries.', BLOCKED: 'The test card service is not answering.' }[status] || '';
    const tc = await tx.testCase.create({ data: {
      projectId: project.id, code: code('TC', i + 1), title, module, priority, type, expectedResult, status, actualResult, suiteId: suites[module], ...by,
      steps: steps.map((s) => s[0]), stepExpected: steps.map((s) => s[1]), requirementRef: requirements[req].code, requirements: { connect: { id: requirements[req].id } },
    } });
    await tx.testRunItem.create({ data: { runId: run.id, testCaseId: tc.id, code: tc.code, title, position: i, status, assigneeId: status === 'NOT_RUN' ? user.id : null } });
    if (status === 'NOT_RUN') continue;
    const result = await tx.testExecution.create({ data: { testCaseId: tc.id, status, actualResult, stepResults: steps.map((_, n) => (status === 'PASSED' ? 'PASSED' : n === 0 ? status : 'NOT_RUN')), snapshot: snapshotOf(tc), caseVersion: 1, build: run.build, environment: run.environment, runId: run.id, executedById: user.id } });
    if (status === 'FAILED') {
      await tx.bug.create({ data: { projectId: project.id, code: code('BUG', 1), title: 'Account is not locked after 5 wrong passwords', module, severity: 'CRITICAL', priority: 'P1', status: 'ASSIGNED', assigneeId: user.id, testCaseId: tc.id, executionId: result.id,
        steps: steps.map((s, n) => `${n + 1}. ${s[0]}`).join('\n'), expectedResult: 'The account is locked for 15 minutes', actualResult, environment: 'QA', ...by } });
    }
  }
  await tx.activityLog.create({ data: { projectId: project.id, userId: user.id, message: 'Created the sample project' } });
  return project;
}
