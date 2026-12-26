// Turns an AI reply into clean, valid test cases. No database access, so it is easy to test on its own.
import { TYPES } from '../constants.js';

const text = (v, max) => (Array.isArray(v) ? v.join('\n') : v == null ? '' : String(v)).trim().slice(0, max);

export function normalizeCase(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = text(raw.type, 20).toUpperCase().replace(/[\s-]+/g, '_');
  const priority = text(raw.priority, 5).toUpperCase();
  const steps = (Array.isArray(raw.steps) ? raw.steps : text(raw.steps, 20_000).split('\n'))
    .map((s) => text(s, 1000).replace(/^(step\s*)?\d+\s*[.):-]\s*/i, ''))
    .filter(Boolean).slice(0, 50);
  const result = {
    title: text(raw.title, 200),
    module: text(raw.module, 100),
    type: TYPES.includes(type) ? type : 'FUNCTIONAL',
    priority: /^P[0-3]$/.test(priority) ? priority : 'P2',
    preconditions: text(raw.preconditions, 5000),
    steps,
    testData: text(raw.testData ?? raw.test_data, 5000),
    expectedResult: text(raw.expectedResult ?? raw.expected_result ?? raw.expected, 5000),
  };
  return result.title.length >= 3 && result.expectedResult ? result : null;
}

export function parseTestCases(reply) {
  const cleaned = reply.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let data;
  try { data = JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
  const list = Array.isArray(data.testCases) ? data.testCases : Array.isArray(data.test_cases) ? data.test_cases : null;
  if (!list) return null;
  const testCases = list.map(normalizeCase).filter(Boolean).slice(0, 50);
  if (!testCases.length) return null;
  return {
    testCases,
    summary: text(data.summary, 1000),
    assumptions: (Array.isArray(data.assumptions) ? data.assumptions : []).map((a) => text(a, 500)).filter(Boolean).slice(0, 15),
  };
}

export const casesMarkdown = ({ summary, assumptions, testCases }) => [
  `Generated **${testCases.length} test cases**.${summary ? ` ${summary}` : ''}`,
  assumptions.length ? `\n**Assumptions**\n${assumptions.map((a) => `- ${a}`).join('\n')}` : '',
  '\nReview them below, untick any you don\'t want, then save them to Test Cases.',
].join('\n');
