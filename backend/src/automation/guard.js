// A guardrail (not a full sandbox): scripts may only use Playwright, not Node.js system features.
// Real isolation for a public server comes from running the worker in a separate container.
const RULES = [
  [/\brequire\s*\(/, 'require() is not allowed'],
  [/\bimport\s*\(/, 'dynamic import() is not allowed'],
  [/\bprocess\s*\./, 'process.* is not allowed'],
  [/\bchild_process\b|\bworker_threads\b|\bnode:/, 'Node.js system modules are not allowed'],
  [/\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(/, 'eval and new Function are not allowed'],
  [/\bglobalThis\b|\b__proto__\b|\bconstructor\s*\.\s*constructor\b/, 'access to globals is not allowed'],
  [/\.addInitScript\s*\(\s*\{\s*path/, 'loading local files is not allowed'],
  [/\bsetInputFiles\s*\(\s*['"`]/, 'uploading files from the server disk is not allowed'],
];

export function checkScript(code) {
  const problems = [];
  for (const m of code.matchAll(/\bimport\s+(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/g)) {
    if (m[1] !== '@playwright/test') problems.push(`Only '@playwright/test' can be imported (found '${m[1]}')`);
  }
  if (!/from\s+['"]@playwright\/test['"]/.test(code)) problems.push("Start with: import { test, expect } from '@playwright/test';");
  for (const [re, msg] of RULES) if (re.test(code)) problems.push(msg);
  if (!/\btest(\.\w+)?\s*\(/.test(code)) problems.push('The script has no test(...)');
  return [...new Set(problems)];
}
