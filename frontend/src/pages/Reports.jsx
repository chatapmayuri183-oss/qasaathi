import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { useApp } from '../App.jsx';
import { label, dateTime } from '../lib/api.js';
import { Bars } from '../components/Bars.jsx';
import { download, tablesToXlsx } from '../lib/exporters.js';
import { Async, Badge, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';
import { CoverageBadge } from './Requirements.jsx';

const RANGES = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All time']];

const Kpi = ({ name, value, hint }) => (
  <div className="card break-inside-avoid" data-testid={`kpi-${name}`}>
    <p className="label-text">{name}</p><p className="kpi mt-1">{value}</p>{hint && <p className="text-xs text-2">{hint}</p>}
  </div>
);
const Section = ({ title, children }) => <section className="space-y-3"><h2 className="border-b border-theme pb-1.5 text-xl font-semibold tracking-tight">{title}</h2>{children}</section>;
const MISSED_TEXT = { NO_TEST: 'No test case covered it', NOT_RUN: 'A test case exists, but it was not run', TOO_SHALLOW: 'The test case did not look closely enough', ENVIRONMENT: 'Only happens with other data or devices', OTHER: 'Another reason', UNKNOWN: 'Not decided yet' };

const Table = ({ columns, rows, empty = 'No data in this period.' }) => (
  rows.length === 0 ? <p className="text-sm text-2">{empty}</p> : (
    <div className="overflow-x-auto"><table className="w-full">
      <thead><tr>{columns.map((c) => <th key={c} className="th">{c}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="td">{v}</td>)}</tr>)}</tbody>
    </table></div>
  ));

const Results = ({ value }) => <span className="inline-flex gap-1" role="img" aria-label={[...value].map((c) => (c === 'P' ? 'passed' : 'failed')).join(', ')}>{[...value].map((c, i) => <span key={i} aria-hidden="true" className={`tag !px-1.5 ${c === 'P' ? 'tone-pass' : 'tone-fail'}`}>{c}</span>)}</span>;
const toBars = (obj, order) => order.map((k) => ({ key: k, name: label(k), count: obj[k] || 0 }));

export default function Reports() {
  const { project } = useApp();
  const { toast } = useUi();
  const [days, setDays] = useState('30');
  const base = `/projects/${project.id}/reports`;
  const report = useLoad(`${base}?days=${days}`);
  const rangeName = RANGES.find(([v]) => v === days)[1];

  const excel = async (r) => {
    try {
      const e = r.execution; const d = r.defects;
      const blob = await tablesToXlsx([
        { name: 'Summary', columns: ['Metric', 'Value'], rows: [
          ['Project', `${r.project.key} — ${r.project.name}`], ['Period', rangeName], ['Generated', dateTime(r.range.generatedAt)],
          ['Test cases', e.totalCases], ['Executed', `${e.executed} (${e.executionPercent}%)`], ['Pass rate', `${e.passRate}%`], ['Runs in period', e.runsInRange],
          ['Open bugs', d.open], ['Defect leakage', d.leakage.percent === null ? 'No bugs yet' : `${d.leakage.percent}% (${d.leakage.customer} of ${d.leakage.total} bugs found by customers)`], ['Average open bug age (days)', d.avgOpenAgeDays], ['Requirement coverage', `${r.coverage.coveragePercent}%`],
          ['API runs', r.api.runs], ['API pass rate', `${r.api.passRate}%`], ['API p95 (ms)', r.api.p95Ms]] },
        { name: 'Execution trend', columns: ['Date', 'Passed', 'Failed', 'Blocked', 'Skipped'], rows: e.trend.map((t) => [t.date, t.PASSED, t.FAILED, t.BLOCKED, t.SKIPPED]) },
        { name: 'By module', columns: ['Module', 'Test cases', 'Passed', 'Failed', 'Blocked', 'Not run', 'Bugs'], rows: e.byModule.map((m) => [m.module, m.total, m.PASSED, m.FAILED, m.BLOCKED, m.NOT_RUN, m.bugs]) },
        { name: 'By environment', columns: ['Environment', 'Results', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Pass rate %'], rows: e.byEnvironment.map((x) => [x.environment, x.total, x.PASSED, x.FAILED, x.BLOCKED, x.SKIPPED, x.passRate]) },
        { name: 'Top failing tests', columns: ['Test case', 'Title', 'Module', 'Failures', 'Current status'], rows: e.topFailing.map((t) => [t.code, t.title, t.module, t.failures, t.status]) },
        { name: 'Unstable tests', columns: ['Test case', 'Title', 'Last results', 'Switches'], rows: e.unstable.map((t) => [t.code, t.title, t.results, t.switches]) },
        { name: 'Defect density', columns: ['Module', 'Bugs', 'Test cases', 'Bugs per 10 tests'], rows: d.defectDensity.map((m) => [m.module, m.bugs, m.testCases, m.perTenTests]) },
        { name: 'Oldest open bugs', columns: ['Bug', 'Title', 'Severity', 'Status', 'Age (days)', 'Assignee'], rows: d.oldestOpen.map((b) => [b.code, b.title, b.severity, b.status, b.ageDays, b.assignee || '']) },
        { name: 'API endpoints', columns: ['Endpoint', 'Runs', 'Pass rate %', 'Avg ms', 'p95 ms'], rows: r.api.endpoints.map((x) => [x.endpoint, x.runs, x.passRate, x.avgMs, x.p95Ms]) },
        { name: 'Uncovered requirements', columns: ['Requirement', 'Title', 'Priority'], rows: r.coverage.uncoveredRequirements.map((x) => [x.code, x.title, x.priority]) },
      ]);
      download(blob, `${project.key}-report-${days}d-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err) { toast(`Export failed: ${err.message}`, 'error'); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Reports & Analytics <span className="hidden text-base font-normal print:inline">— {project.key} {project.name}, {rangeName}</span></ModuleTitle>
        <select className="input !w-auto print:hidden" aria-label="Report period" value={days} onChange={(e) => setDays(e.target.value)}>
          {RANGES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <button className="btn print:hidden" onClick={() => window.print()} title="Opens the print dialog. Choose 'Save as PDF' as the printer."><Printer size={16} />Print / Save as PDF</button>
        <button className="btn print:hidden" disabled={!report.data} onClick={() => excel(report.data)}><FileSpreadsheet size={16} />Excel (all tables)</button>
        <div className="flex flex-wrap items-center gap-1 text-sm print:hidden">
          <span className="text-2">CSV:</span>
          {['executions', 'defects', 'api'].map((t) => <a key={t} className="btn" href={`/api${base}/export?type=${t}&days=${days}`} download>{label(t)}</a>)}
        </div>
      </div>

      <Async state={report}>{(r) => {
        const e = r.execution; const d = r.defects;
        return (
          <div className="space-y-8">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Kpi name="Executed" value={`${e.executionPercent}%`} hint={`${e.executed} of ${e.totalCases} test cases`} />
              <Kpi name="Pass rate" value={`${e.passRate}%`} hint="of executed test cases" />
              <Kpi name="Runs" value={e.runsInRange} hint={rangeName} />
              <Kpi name="Open bugs" value={d.open} hint={`avg age ${d.avgOpenAgeDays} days`} />
              <Kpi name="Coverage" value={`${r.coverage.coveragePercent}%`} hint={`${r.coverage.covered} of ${r.coverage.total} requirements`} />
              <Kpi name="API pass rate" value={`${r.api.passRate}%`} hint={`${r.api.runs} runs · p95 ${r.api.p95Ms} ms`} />
            </div>

            <Section title="Test execution">
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="card lg:col-span-2"><h3 className="mb-3 text-base font-semibold">Executions per day ({rangeName.toLowerCase()})</h3>
                  <Bars data={e.trend.map((t) => ({ ...t, name: t.date.slice(5) }))} keys={['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED']} /></div>
                <div className="card"><h3 className="mb-3 text-base font-semibold">Current status of all test cases</h3>
                  <Bars data={toBars(e.statusNow, ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'])} /></div>
              </div>
              <div className="grid gap-4">
                <div className="card"><h3 className="mb-3 text-base font-semibold">By module</h3>
                  <Table columns={['Module', 'Cases', 'Passed', 'Failed', 'Blocked', 'Not run', 'Bugs']} rows={e.byModule.map((m) => [m.module, m.total, m.PASSED, m.FAILED, m.BLOCKED, m.NOT_RUN, m.bugs])} /></div>
                <div className="card"><h3 className="mb-3 text-base font-semibold">Most frequently failing tests</h3>
                  <Table columns={['Test case', 'Title', 'Failures', 'Now']} rows={e.topFailing.map((t) => [t.code, t.title, t.failures, <Badge key="s" value={t.status} />])} empty="No failures in this period." /></div>
              </div>
              <div className="card"><h3 className="text-base font-semibold">By environment</h3><p className="mb-3 text-sm text-2">Every result recorded in this period. A test that passes in one place and fails in another points to a setup problem.</p>
                <Table columns={['Environment', 'Results', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Pass rate']} rows={e.byEnvironment.map((x) => [x.environment, x.total, x.PASSED, x.FAILED, x.BLOCKED, x.SKIPPED, `${x.passRate}%`])} /></div>
              <div className="card"><h3 className="text-base font-semibold">Unstable automated tests</h3><p className="mb-3 text-sm text-2">Their result keeps switching between passed and failed, so one failure says little. Repair them first. From the last 10 automated results of each test, oldest first.</p>
                <Table columns={['Test case', 'Title', 'Last results', 'Switches']} rows={e.unstable.map((t) => [<Link key="l" className="link" to={`/test-cases/${t.code}`}>{t.code}</Link>, t.title, <Results key="r" value={t.results} />, t.switches])} empty="No automated test keeps switching." /></div>
              <div className="card"><h3 className="mb-3 text-base font-semibold">Runs by tester</h3>
                <Table columns={['Tester', 'Runs']} rows={e.byTester.map((t) => [t.name, t.runs])} /></div>
            </Section>

            <Section title="Defects">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="card"><h3 className="mb-3 text-base font-semibold">Open bugs by severity</h3><Bars data={toBars(d.bySeverityOpen, ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'])} /></div>
                <div className="card"><h3 className="mb-3 text-base font-semibold">All bugs by status</h3>
                  <Bars data={toBars(d.byStatus, ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'VERIFIED', 'CLOSED', 'REOPENED'])} /></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Kpi name="Bugs reported" value={d.createdInRange} hint={`${rangeName}, ${d.total} in total`} />
                <Kpi name="Bugs closed" value={d.closedInRange} hint="verified or closed in this period" />
                <Kpi name="Defect leakage" value={d.leakage.percent === null ? '–' : `${d.leakage.percent}%`} hint={d.leakage.total ? `${d.leakage.customer} of ${d.leakage.total} bugs were found by customers first. Lower is better.` : 'No bugs reported in this period'} />
              </div>
              {d.missed?.total > 0 && <div className="card"><h3 className="mb-1 text-base font-semibold">Bugs that customers found ({d.missed.total})</h3>
                <p className="mb-3 text-sm text-2">Why testing missed them. The biggest number shows what to improve first.</p>
                <Table columns={['Reason', 'Bugs']} rows={Object.entries(d.missed.byReason).sort((a, b) => b[1] - a[1]).map(([k, n]) => [MISSED_TEXT[k] || k, n])} /></div>}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="card"><h3 className="mb-3 text-base font-semibold">Oldest open bugs</h3>
                  <Table columns={['Bug', 'Title', 'Severity', 'Age', 'Assignee']} rows={d.oldestOpen.map((b) => [b.code, b.title, <Badge key="s" value={b.severity} />, `${b.ageDays} d`, b.assignee || '—'])} empty="No open bugs." /></div>
                <div className="card"><h3 className="mb-3 text-base font-semibold">Defect density (bugs per 10 test cases)</h3>
                  <Table columns={['Module', 'Bugs', 'Test cases', 'Per 10 tests']} rows={d.defectDensity.map((m) => [m.module, m.bugs, m.testCases, m.perTenTests])} /></div>
              </div>
            </Section>

            <Section title="API testing">
              <div className="card"><h3 className="mb-3 text-base font-semibold">Endpoints (slowest first)</h3>
                <Table columns={['Endpoint', 'Runs', 'Pass rate', 'Avg', 'p95']} rows={r.api.endpoints.map((x) => [x.endpoint, x.runs, `${x.passRate}%`, `${x.avgMs} ms`, `${x.p95Ms} ms`])} empty="No API runs in this period." /></div>
            </Section>

            <Section title="Requirement coverage">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
                {Object.entries(r.coverage.byCoverage).map(([k, v]) => <div key={k} className="card text-center"><CoverageBadge value={k} /><p className="mt-1 text-xl font-bold">{v}</p></div>)}
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="card"><h3 className="mb-3 text-base font-semibold">Requirements without test cases</h3>
                  <Table columns={['Requirement', 'Title', 'Priority']} rows={r.coverage.uncoveredRequirements.map((x) => [x.code, x.title, <Badge key="p" value={x.priority} />])} empty="Every requirement has at least one test case." /></div>
                <div className="card"><h3 className="mb-3 text-base font-semibold">Requirements with failing tests</h3>
                  <Table columns={['Requirement', 'Title', 'Priority']} rows={r.coverage.failingRequirements.map((x) => [x.code, x.title, <Badge key="p" value={x.priority} />])} empty="No requirement has a failing test." /></div>
              </div>
            </Section>
            <p className="text-xs text-2">Generated {dateTime(r.range.generatedAt)} by QASaathi.</p>
          </div>
        );
      }}</Async>
    </div>
  );
}
