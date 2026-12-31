// Turns the rows of an Excel or CSV file into test cases. No imports here, so it can be tested on its own.
export const FIELDS = [
  { key: 'title', label: 'Title', required: true, names: ['title', 'test case title', 'test case name', 'test case', 'name', 'summary', 'test title', 'scenario', 'test scenario', 'test case description'] },
  { key: 'expectedResult', label: 'Expected result', required: true, names: ['expected result', 'expected results', 'expectedresult', 'expected', 'expected outcome', 'expected output', 'steps expected result'] },
  { key: 'steps', label: 'Test steps', names: ['steps', 'test steps', 'step', 'test step', 'steps to execute', 'steps to reproduce', 'procedure', 'step description', 'step action', 'action', 'steps step'] },
  { key: 'stepExpected', label: 'Expected result of each step', names: ['step expected', 'stepexpected', 'step expected result', 'expected result of step', 'step result', 'steps expected'] },
  { key: 'priority', label: 'Priority', names: ['priority', 'prio', 'importance'] },
  { key: 'type', label: 'Test type', names: ['type', 'test type', 'category', 'testing type'] },
  { key: 'module', label: 'Module', names: ['module', 'section', 'component', 'feature', 'area', 'folder', 'suite', 'screen', 'components', 'module name'] },
  { key: 'preconditions', label: 'Preconditions', names: ['preconditions', 'precondition', 'pre conditions', 'pre condition', 'pre requisite', 'prerequisites', 'pre requisites', 'prerequisite'] },
  { key: 'testData', label: 'Test data', names: ['test data', 'testdata', 'data', 'input data', 'input'] },
  { key: 'description', label: 'Description', names: ['description', 'objective', 'details', 'notes'] },
  { key: 'requirementRef', label: 'Requirement ID', names: ['requirement id', 'requirementref', 'requirement', 'req id', 'references', 'user story', 'story id', 'requirement no'] },
  { key: 'id', label: 'ID in the file (only used to join rows of one test case)', names: ['id', 'test case id', 'tc id', 'code', 'case id', 'test id', 'issue key', 'key', 'tc no', 'test case no'] },
];

const simple = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cell = (v) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).replace(/\r\n?/g, '\n').trim();

/** The first row with at least two filled cells holds the column names; report titles above it are skipped. */
export function splitHeader(sheet) {
  const at = sheet.findIndex((row) => row.filter((c) => cell(c)).length >= 2);
  if (at < 0) return { headers: [], rows: [], firstRow: 0 };
  return { headers: sheet[at].map((c, i) => cell(c) || `Column ${i + 1}`), rows: sheet.slice(at + 1), firstRow: at + 2 };
}

/** { title: 3, priority: 5, … }: which column fills which field, guessed from the column names. */
export function guessColumns(headers) {
  const clean = headers.map(simple);
  const used = new Set();
  const out = {};
  for (const f of FIELDS) {
    const at = f.names.map((n) => clean.findIndex((h, i) => h === n && !used.has(i))).find((i) => i >= 0);
    if (at === undefined) continue;
    out[f.key] = at;
    used.add(at);
  }
  return out;
}

const PRIORITY = {
  P0: ['p0', 'critical', 'highest', 'blocker', 'urgent', 'very high', 'must have', 'must'], P1: ['p1', 'high', 'major', 'should have'],
  P2: ['p2', 'medium', 'normal', 'moderate', 'med', 'average', 'could have'], P3: ['p3', 'low', 'lowest', 'minor', 'trivial', 'very low', 'p4', 'p5'],
};
export const guessPriority = (v) => Object.keys(PRIORITY).find((p) => PRIORITY[p].includes(simple(v))) || null;
const TYPE = {
  POSITIVE: ['positive', 'happy path'], NEGATIVE: ['negative'], BOUNDARY: ['boundary', 'boundary value', 'bva'], EDGE: ['edge', 'edge case'], FUNCTIONAL: ['functional', 'function', 'manual', 'acceptance', 'integration', 'system', 'other'],
  REGRESSION: ['regression'], SMOKE: ['smoke', 'smoke sanity', 'smoke and sanity'], SANITY: ['sanity'], UI: ['ui', 'usability', 'gui', 'ui ux', 'look and feel'],
};
export const guessType = (v) => Object.keys(TYPE).find((t) => TYPE[t].includes(simple(v).replace(/ (testing|test)$/, ''))) || null;

/** "1. Open  2. Log in" on one line, or one step per line: both become a list without the numbers. */
export function splitSteps(text) {
  const oneLine = !text.includes('\n') && /^\s*(?:step\s*)?1\s*[.):-]\s+/i.test(text) && /\s(?:step\s*)?2\s*[.):-]\s+/i.test(text);
  return (oneLine ? text.split(/\s+(?=(?:step\s*)?\d{1,2}\s*[.):-]\s+)/i) : text.split('\n'))
    .map((s) => s.replace(/^\s*(?:(?:step\s*)?\d{1,2}\s*[.):-]\s+|step\s*\d{1,2}\s*$|[-•*]\s+)/i, '').trim()).filter(Boolean);
}

/**
 * Builds test cases. A row without a title (or with the same ID as the row above) adds its step to the test case above it.
 * `values` holds the choices made for priority and type words this file does not recognise.
 */
export function buildCases({ headers, rows, firstRow }, columns, { values = {}, fillExpected = false } = {}) {
  const cases = [];
  const unknown = { priority: new Set(), type: new Set() };
  rows.forEach((row, i) => {
    const get = (key) => (columns[key] === undefined || columns[key] === '' ? '' : cell(row[columns[key]]));
    if (!row.some((c) => cell(c))) return;
    const title = get('title').replace(/\s+/g, ' ');
    const id = get('id');
    const last = cases.at(-1);
    const steps = splitSteps(get('steps'));
    if (last && ((!title && (!id || id === last.id)) || (id && id === last.id && title === last.title))) {
      last.parts.push({ steps, expected: get('stepExpected') || get('expectedResult') });
      return;
    }
    const pick = (field, guess, fallback) => {
      const raw = get(field);
      if (!raw) return fallback;
      const known = guess(raw);
      if (known) return known;
      unknown[field].add(raw);
      return values[`${field}:${raw}`] || fallback;
    };
    cases.push({
      row: firstRow + i, id, title, parts: [{ steps, expected: get('stepExpected') || get('expectedResult') }], overall: get('expectedResult'), lines: get('stepExpected').split('\n').map((s) => s.trim()),
      priority: pick('priority', guessPriority, 'P2'), type: pick('type', guessType, 'FUNCTIONAL'),
      ...Object.fromEntries(['module', 'preconditions', 'testData', 'description', 'requirementRef'].map((k) => [k, get(k)])),
    });
  });
  for (const c of cases) {
    const { parts, overall, lines } = c;
    c.steps = parts.flatMap((p) => p.steps);
    c.expectedResult = overall;
    if (parts.length > 1 && parts.filter((p) => p.expected).length > 1) {
      // One row per step: each expected result belongs to the last step of its row, and the last one is the result of the whole test.
      c.stepExpected = parts.flatMap((p) => p.steps.map((_, n) => (n === p.steps.length - 1 ? p.expected : '')));
      c.expectedResult = parts.findLast((p) => p.expected).expected;
    } else if (columns.stepExpected !== undefined && columns.stepExpected !== '' && lines.some(Boolean) && parts.length === 1) {
      c.stepExpected = c.steps.map((_, n) => lines[n] || '');
      c.expectedResult ||= lines.findLast(Boolean);
    } else if (!overall) c.expectedResult = parts.findLast((p) => p.expected)?.expected || '';
    delete c.parts; delete c.overall; delete c.lines;
  }
  const problems = [];
  for (const c of cases) {
    if (!c.expectedResult && fillExpected) c.expectedResult = 'To be written';
    if (c.title.length < 3) problems.push(`Row ${c.row}: ${c.title ? 'the title is too short' : 'there is no title'}`);
    else if (c.title.length > 200) problems.push(`Row ${c.row}: the title is longer than 200 characters`);
    if (!c.expectedResult) problems.push(`Row ${c.row}: there is no expected result`);
    if (c.steps.length > 50) problems.push(`Row ${c.row}: more than 50 steps`);
  }
  const skipped = headers.filter((_, i) => !Object.values(columns).map(String).includes(String(i)));
  return { cases, problems, skipped, unknown: { priority: [...unknown.priority], type: [...unknown.type] }, missingExpected: cases.some((c) => !c.expectedResult) };
}

/** Small groups, so a large file does not make one request that is too big. */
export function inGroups(cases, maxRows = 200, maxSize = 500_000) {
  const groups = [[]];
  let size = 0;
  for (const c of cases) {
    const length = JSON.stringify(c).length * 2;
    if (groups.at(-1).length && (groups.at(-1).length >= maxRows || size + length > maxSize)) { groups.push([]); size = 0; }
    groups.at(-1).push(c);
    size += length;
  }
  return groups;
}
