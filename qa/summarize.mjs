// Turns the Playwright JSON report(s) into qa/results/run-N.json: one entry per check.
import fs from 'node:fs';
const [, , out, ...inputs] = process.argv;
const checks = [];
const walk = (suite, file) => {
  for (const s of suite.suites || []) walk(s, s.file || file);
  for (const spec of suite.specs || []) {
    for (const t of spec.tests) {
      const r = t.results.at(-1) || {};
      const category = (spec.title.match(/^\[(\w+)\]/) || [])[1] || 'FUNC';
      checks.push({
        id: `${category}-${String(checks.filter((c) => c.category === category).length + 1).padStart(2, '0')}`,
        category, title: spec.title.replace(/^\[\w+\]\s*/, ''), file: spec.file || file,
        status: r.status === 'passed' ? 'PASSED' : r.status === 'skipped' ? 'SKIPPED' : 'FAILED',
        durationMs: r.duration || 0,
        issues: (r.errors || []).map((e) => (e.message || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').slice(0, 6).join('\n')),
        notes: (t.annotations || []).filter((a) => a.type !== 'skip').map((a) => `${a.type}: ${a.description}`),
      });
    }
  }
};
for (const f of inputs) walk(JSON.parse(fs.readFileSync(f, 'utf8')), '');
const summary = { at: new Date().toISOString(), total: checks.length,
  passed: checks.filter((c) => c.status === 'PASSED').length, failed: checks.filter((c) => c.status === 'FAILED').length, skipped: checks.filter((c) => c.status === 'SKIPPED').length };
fs.writeFileSync(out, JSON.stringify({ summary, checks }, null, 2));
console.log(JSON.stringify(summary));
for (const c of checks.filter((x) => x.status === 'FAILED')) console.log(`FAIL ${c.id} ${c.title}\n   ${c.issues.join('\n   ').slice(0, 900)}`);
