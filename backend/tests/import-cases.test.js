// The Excel/CSV column matching runs in the browser, but it is plain logic, so it is tested here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCases, guessColumns, inGroups, splitHeader, splitSteps } from '../../frontend/src/lib/importCases.js';

test('finds the header below a title row, and guesses columns from common names', () => {
  const t = splitHeader([['Shop test cases', null, null], ['TC ID', 'Test Scenario', 'Test Steps', 'Expected Results', 'Priority', 'Owner'], ['1', 'Log in', '1. Open 2. Sign in', 'Dashboard', 'High', 'Asha']]);
  const columns = guessColumns(t.headers);
  assert.deepEqual(columns, { title: 1, expectedResult: 3, steps: 2, priority: 4, id: 0 });
  const { cases, skipped, problems } = buildCases(t, columns);
  assert.deepEqual([cases[0].row, cases[0].priority, cases[0].steps], [3, 'P1', ['Open', 'Sign in']]);
  assert.deepEqual([skipped, problems], [['Owner'], []]);
});

test('a test case written over several rows becomes one test case', () => {
  const t = splitHeader([['Title', 'Step', 'Expected'], ['Pay', 'Add an item', 'It is in the cart'], [null, 'Pay by card', 'Receipt shown'], ['Refund', 'Ask for a refund', 'Money returned']]);
  const { cases } = buildCases(t, guessColumns(t.headers));
  assert.equal(cases.length, 2);
  assert.deepEqual([cases[0].steps, cases[0].stepExpected, cases[0].expectedResult], [['Add an item', 'Pay by card'], ['It is in the cart', 'Receipt shown'], 'Receipt shown']);
  assert.deepEqual([cases[1].stepExpected, cases[1].expectedResult], [undefined, 'Money returned']);
});

test('two test cases with the same title but different IDs stay separate', () => {
  const t = splitHeader([['ID', 'Title', 'Expected'], ['1', 'Same', 'a'], ['2', 'Same', 'b']]);
  assert.equal(buildCases(t, guessColumns(t.headers)).cases.length, 2);
});

test('unknown words can be matched, and missing expected results are reported or filled', () => {
  const t = splitHeader([['Title', 'Expected', 'Priority', 'Type'], ['One', '', 'Showstopper', 'Exploratory']]);
  const columns = guessColumns(t.headers);
  const first = buildCases(t, columns);
  assert.deepEqual([first.unknown, first.problems], [{ priority: ['Showstopper'], type: ['Exploratory'] }, ['Row 2: there is no expected result']]);
  const second = buildCases(t, columns, { values: { 'priority:Showstopper': 'P0' }, fillExpected: true });
  assert.deepEqual([second.cases[0].priority, second.cases[0].expectedResult, second.problems], ['P0', 'To be written', []]);
});

test('steps lose their numbers but keep numbers that belong to the text', () => {
  assert.deepEqual(splitSteps('Step 1: Open\n2) Enter 2.5 kg\n- Save'), ['Open', 'Enter 2.5 kg', 'Save']);
  assert.deepEqual(splitSteps('10 users log in at once'), ['10 users log in at once']);
});

test('large files are sent in groups', () => assert.deepEqual(inGroups(Array.from({ length: 450 }, (_, i) => ({ i }))).map((g) => g.length), [200, 200, 50]));
