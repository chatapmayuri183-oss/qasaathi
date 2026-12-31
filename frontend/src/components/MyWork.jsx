import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, Compass, ListChecks, ListTodo, Rocket } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api, label, dateOnly } from '../lib/api.js';
import { Badge, CardTitle, useLoad, useUi } from './ui.jsx';
import { RunProgress } from './RunProgress.jsx';
import { verdictOf } from './Readiness.jsx';

/** Everything this person has to do now, across all their projects. */
export function MyWork() {
  const { data: loaded } = useLoad('/dashboard/my-work');
  if (!loaded) return null;
  const data = { runs: [], bugs: [], retest: [], reviews: [], ...loaded }; // an older server may not send every list
  const nothing = !data.runs.length && !data.bugs.length && !data.retest.length && !data.reviews.length;
  const bugRow = (b, action) => (
    <li key={b.code} className="flex items-start gap-2"><Badge value={b.severity} /><div className="min-w-0 flex-1"><Link className="link" to={`/bugs/${b.code}`}>{b.title}</Link><p className="text-xs text-2">{b.code}</p></div>{action}</li>
  );
  return (
    <section className="card !p-5" aria-label="My work">
      <CardTitle icon={ListTodo} right={<span className="text-xs text-2">From all your projects</span>}>My work</CardTitle>
      {nothing ? <p className="text-sm text-2">Nothing is waiting for you. Tests and bugs assigned to you will appear here.</p> : (
        <div className={`grid gap-x-8 gap-y-5 text-sm ${data.reviews.length ? 'md:grid-cols-2 xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
          <div><h3 className="mb-2 font-semibold">Tests to run ({data.runs.reduce((n, r) => n + r.left, 0)})</h3>
            {data.runs.length === 0 ? <p className="text-2">None.</p> : <ul className="space-y-2">{data.runs.map((r) => (
              <li key={r.id} className="flex items-center gap-2"><div className="min-w-0 flex-1"><Link className="link" to={`/test-runs/${r.code}?who=me`}>{r.name}</Link><p className="text-xs text-2">{r.code}{r.build && ` · build ${r.build}`}</p></div><span className="whitespace-nowrap">{r.left} of {r.total} left</span></li>
            ))}</ul>}</div>
          <div><h3 className="mb-2 font-semibold">Bugs assigned to me ({data.bugs.length})</h3>
            {data.bugs.length === 0 ? <p className="text-2">None.</p> : <ul className="max-h-64 space-y-2 overflow-y-auto">{data.bugs.map((b) => bugRow(b, <span className="text-xs text-2">{label(b.status)}</span>))}</ul>}</div>
          <div><h3 className="mb-2 font-semibold">Fixes to check ({data.retest.length})</h3>
            {data.retest.length === 0 ? <p className="text-2">None.</p> : <ul className="max-h-64 space-y-2 overflow-y-auto">{data.retest.map((b) => bugRow(b, b.testCase && !b.testCase.archivedAt && <Link className="btn-soft btn-sm" to={`/test-cases/${b.testCase.code}`}>Run {b.testCase.code}</Link>))}</ul>}</div>
          {data.reviews.length > 0 && <div><h3 className="mb-2 font-semibold">Test cases to review ({data.reviews.length})</h3>
            <ul className="max-h-64 space-y-2 overflow-y-auto">{data.reviews.map((t) => <li key={t.code}><Link className="link" to={`/test-cases/${t.code}`}>{t.title}</Link><p className="text-xs text-2">{t.code}</p></li>)}</ul></div>}
        </div>
      )}
    </section>
  );
}

/** Releases being tested now, or open runs that belong to no release. */
export function ReleaseProgress({ releases, openRuns }) {
  if (!releases.length && !openRuns.length) return null;
  return (
    <section className="card !p-5" aria-label="Release progress">
      <CardTitle icon={Rocket} right={<Link to="/test-runs" className="text-xs font-medium text-brand hover:underline">All test runs</Link>}>Release progress</CardTitle>
      <div className="grid gap-4 md:grid-cols-2">
        {releases.map((r) => (
          <article key={r.id} className="tile space-y-2 !p-4 text-sm"><div className="flex flex-wrap items-center gap-2"><Link className="link mr-auto font-semibold" to={`/releases/${r.project}/${r.id}`}>{r.project} release {r.name}</Link><span className={`tag ${r.ready ? 'tone-pass' : r.started ? 'tone-warn' : 'tone-neutral'}`}>{verdictOf(r)}</span></div>
            <RunProgress counts={r.counts} compact />
            <p className="text-xs text-2">{r.targetDate && `Planned for ${dateOnly(r.targetDate)}. `}{r.started && r.missing.length > 0 && `Missing: ${r.missing.slice(0, 2).map((m) => m.toLowerCase().replace(/p0/, 'P0')).join('; ')}${r.missing.length > 2 ? `; and ${r.missing.length - 2} more` : ''}.`}</p></article>
        ))}
        {openRuns.map((r) => (
          <article key={r.id} className="tile space-y-2 !p-4 text-sm"><Link className="link font-semibold" to={`/test-runs/${r.code}`}>{r.name}</Link><p className="text-xs text-2">{r.code}{r.build && ` · build ${r.build}`} · open test run</p><RunProgress counts={r.counts} compact /></article>
        ))}
      </div>
    </section>
  );
}

const STEPS = [
  ['project', 'Create a project', 'A project holds everything about one product.', { to: '/projects', state: { create: true } }],
  ['cases', 'Add your test cases', 'Write one, or import your Excel file.', { to: '/test-cases' }],
  ['run', 'Start a test run', 'Choose the test cases for one build.', { to: '/test-runs', state: { create: true } }],
  ['result', 'Record a result', 'Open the run and press P for passed or F for failed.', { to: '/test-runs' }],
  ['bug', 'Report a bug', 'From a failed test, the steps are filled in for you.', { to: '/bugs', state: { draft: {} } }],
  ['team', 'Add your team', 'Open the project and add people by email.', { to: '/projects' }],
];

/** The way through the app, step by step. It stays on the dashboard until this person hides it, and can be shown again. */
export function FirstSteps() {
  const { user, setUser, canCreate } = useApp();
  const { toast } = useUi();
  if (!canCreate) return null;
  const show = async (visible) => {
    try { setUser(await api('/auth/me/settings', { method: 'PATCH', body: { hideGuide: !visible } })); if (!visible) toast('Guide hidden. “Show first steps” brings it back.'); } catch (err) { toast(err.message, 'error'); }
  };
  if (user.settings?.hideGuide) return <div className="text-right"><button className="btn btn-sm" onClick={() => show(true)}><ListChecks size={15} aria-hidden="true" />Show first steps</button></div>;
  return <Guide onHide={() => show(false)} />;
}

function Guide({ onHide }) {
  const { projects, selectProject } = useApp();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const { data } = useLoad('/dashboard/guide');
  if (!data) return null;
  const done = STEPS.filter(([k]) => data[k]).length;
  const next = STEPS.find(([k]) => !data[k])?.[0];
  const sample = async () => {
    setBusy(true);
    try { const p = await api('/projects/sample', { method: 'POST', body: {} }); await projects.reload(); selectProject(p.id); toast('Sample project created. Look around, and delete it whenever you like.'); navigate('/test-runs'); }
    catch (err) { toast(err.message, 'error'); setBusy(false); }
  };
  return (
    <section className="card !p-5" aria-label="First steps">
      <div className="mb-4 flex flex-wrap items-center gap-2"><h2 className="mr-auto flex items-center gap-2.5 text-base font-semibold"><Compass size={18} className="text-brand" aria-hidden="true" />First steps <span className="font-normal text-2">({done === STEPS.length ? 'all done' : `${done} of ${STEPS.length} done`})</span></h2>
        {!data.project && <button className="btn-soft btn-sm" disabled={busy} onClick={sample}>{busy ? 'Creating…' : 'Try with a sample project'}</button>}
        <button className="btn-ghost btn-sm" onClick={onHide}>Hide this guide</button></div>
      <ol className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">{STEPS.map(([key, title, hint, go]) => (
        <li key={key} className="flex gap-2.5">{data[key] ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-pass" aria-label="Done" /> : <Circle size={18} className="mt-0.5 shrink-0 text-2" aria-label="To do" />}
          <div><Link className="link" style={key === next ? { fontWeight: 600 } : undefined} {...go}>{title}</Link><p className="text-xs text-2">{hint}</p></div></li>
      ))}</ol>
    </section>
  );
}
