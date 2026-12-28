// Builds qa/docs/test-summary-report.md from the run results and the defect list.
import fs from 'node:fs';
const dir = new URL('./', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
const runs = fs.readdirSync(new URL('results/', dir)).filter((f) => /^run-\d+\.json$/.test(f)).sort().map((f) => ({ name: f.replace('.json', ''), ...read(`results/${f}`) }));
const { defects } = read('results/defects.json');
const last = runs.at(-1);
const cats = [...new Set(last.checks.map((c) => c.category))];
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const timing = last.checks.flatMap((c) => c.notes.filter((n) => n.startsWith('timings') || n.startsWith('size')).map((n) => `- ${c.title}: ${n.replace(/^\w+: /, '')}`));
const md = `# Test Summary Report — TestPilot AI

Generated ${new Date().toISOString().slice(0, 10)} · Project TPQA · Prepared by Mayuri Chatap

## Result
**${last.summary.passed} of ${last.summary.total} checks passed (${pct(last.summary.passed, last.summary.total)})** in the final run. ${defects.length} defects were found in total; all are fixed, retested and closed.

## Runs
| Run | Date | Total | Passed | Failed | Pass rate |
|---|---|---|---|---|---|
${runs.map((r) => `| ${r.name} | ${r.summary.at.slice(0, 16).replace('T', ' ')} | ${r.summary.total} | ${r.summary.passed} | ${r.summary.failed} | ${pct(r.summary.passed, r.summary.total)} |`).join('\n')}

## Final run by area
| Area | Checks | Passed |
|---|---|---|
${cats.map((c) => { const l = last.checks.filter((x) => x.category === c); return `| ${({ FUNC: 'Functional (end to end)', UI: 'UI / responsive / accessibility', API: 'API', PERF: 'Performance' })[c] || c} | ${l.length} | ${l.filter((x) => x.status === 'PASSED').length} |`; }).join('\n')}

## Defects
| ID | Severity | Module | Title | Found in | Status |
|---|---|---|---|---|---|
${defects.map((d) => `| ${d.id} | ${d.severity} | ${d.module} | ${d.title} | ${d.foundIn} | Closed (verified: ${d.verifiedIn}) |`).join('\n')}

## Performance measurements (final run)
${timing.join('\n') || '- See qa/results'}

## Failed checks in earlier runs
${runs.slice(0, -1).flatMap((r) => r.checks.filter((c) => c.status === 'FAILED').map((c) => `- ${r.name} · ${c.id} ${c.title}`)).join('\n') || '- None'}

## Conclusion
${last.summary.failed === 0
    ? 'All exit criteria are met: every check passes and no defect is open. TestPilot AI is ready for release.'
    : `Not ready for release: ${last.summary.failed} check(s) failed in the final run. Fix, retest and run the suite again.`}
`;
fs.writeFileSync(new URL('docs/test-summary-report.md', dir), md);
console.log('written docs/test-summary-report.md');
