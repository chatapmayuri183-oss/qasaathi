import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, Bot, Bug, CalendarClock, ClipboardCheck, ClipboardList, Compass, Database, FileText, Gauge, ListChecks, Rocket, Settings2, Sparkles, Users, Webhook } from 'lucide-react';
import { useApp } from '../App.jsx';
import ProjectDialog from '../components/ProjectDialog.jsx';
import { plural } from '../components/ProjectCard.jsx';
import { RunProgress } from '../components/RunProgress.jsx';
import { Async, Badge, CardTitle, useLoad } from '../components/ui.jsx';
import { dateOnly, dateTime, label, plainText } from '../lib/api.js';
import { roleName } from '../components/Team.jsx';
import { CoverageBadge } from './Requirements.jsx';

/** Name on the left, a badge or a short note on the right. */
const Row = ({ to, state, title, code, note, children }) => (
  <li className="flex items-center gap-3 border-b border-theme py-2.5 last:border-0 last:pb-0">
    <div className="min-w-0 flex-1"><Link className="link line-clamp-2 break-words" to={to} state={state}>{title}</Link>{(code || note) && <p className="text-xs text-2">{[code, note].filter(Boolean).join(' · ')}</p>}</div>
    {children && <div className="flex shrink-0 items-center gap-1.5">{children}</div>}
  </li>
);

/** One kind of content: the newest few, with a way to all of them and to a new one. */
const Part = ({ icon, title, total, to, all, add, addState, children }) => (
  <section className="card mb-5 break-inside-avoid !p-5 text-sm" aria-label={title}>
    <CardTitle icon={icon} right={add && <Link className="font-medium text-brand hover:underline" to={to} state={addState}>{add}</Link>}>{title}<span className="font-normal text-2">({total})</span></CardTitle>
    <ul>{children}</ul>
    <p className="pt-3"><Link className="link" to={to}>{all}</Link></p>
  </section>
);

/** Parts with nothing in them yet share one card, so they do not leave holes between the others. */
const NotStarted = ({ parts }) => (
  <section className="card !p-5 text-sm" aria-label="Nothing here yet">
    <CardTitle>Nothing here yet</CardTitle>
    <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2 xl:grid-cols-3">{parts.map(({ icon: Icon, title, to, add, addState, empty }) => (
      <li key={title} className="flex gap-3"><Icon size={18} className="mt-0.5 shrink-0 text-2" aria-hidden="true" />
        <div><p className="font-medium">{title}</p><p className="text-2">{empty}</p><Link className="link" to={to} state={add ? addState : undefined}>{add || 'Open'}</Link></div></li>
    ))}</ul>
  </section>
);

export default function ProjectPage() {
  const { project: p, projects, readOnly, bugsReadOnly, owner, canCreate, selectProject } = useApp();
  const navigate = useNavigate();
  const state = useLoad(`/projects/${p.id}/overview`);
  const team = useLoad(`/projects/${p.id}`);
  const [managing, setManaging] = useState(false);
  const write = !readOnly;
  return (
    <>
      <header className="card !p-5 sm:!p-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="mr-auto min-w-0"><h1 className="page-title break-words">{p.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-2"><Badge value={p.status} /><span>{[p.key, p.type, p.environment, p.startDate && `from ${dateOnly(p.startDate)}`, p.endDate && `until ${dateOnly(p.endDate)}`].filter(Boolean).join(' · ')}</span></p></div>
          {owner && <Link className="btn" to="/activity"><Activity size={16} aria-hidden="true" />Activity log</Link>}
          {canCreate && <button className="btn" onClick={() => setManaging(true)}><Settings2 size={16} aria-hidden="true" />{owner ? 'Manage project' : 'Members and suites'}</button>}
        </div>
        <p className="mt-3 max-w-4xl whitespace-pre-wrap break-words text-sm">{p.description || <span className="text-2">No description yet.</span>}</p>
      </header>

      <Async state={state}>{(d) => {
        const run = d.testCases.total - (d.testCases.statuses.NOT_RUN || 0);
        const passed = d.testCases.statuses.PASSED || 0;
        const parts = [
          { icon: ClipboardList, title: 'Requirements', total: d.requirements.total + d.requirements.obsolete, to: '/requirements', all: 'See all requirements', add: write && 'Add', addState: { create: true }, empty: 'No requirements yet.',
            rows: d.requirements.items.map((r) => <Row key={r.code} to={`/requirements/${r.code}`} title={r.title} code={r.code} note={plural(r.tests, 'test case')}><CoverageBadge value={r.coverage} /></Row>) },
          { icon: ClipboardCheck, title: 'Test cases', total: d.testCases.total, to: '/test-cases', all: 'See all test cases', add: write && 'Add', addState: { create: true }, empty: 'No test cases yet.',
            rows: d.testCases.items.map((t) => <Row key={t.code} to={`/test-cases/${t.code}`} title={t.title} code={t.code}><Badge value={t.priority} /><Badge value={t.status} /></Row>) },
          { icon: ListChecks, title: 'Test runs', total: d.runs.total, to: '/test-runs', all: 'See all test runs', add: write && 'Start a run', addState: { create: true }, empty: 'No test runs yet. A run is one round of testing for one build.',
            rows: d.runs.items.map((r) => <Row key={r.id} to={`/test-runs/${r.code}`} title={r.name} code={r.code} note={`${Object.values(r.counts).reduce((a, b) => a + b, 0) - r.counts.NOT_RUN} of ${Object.values(r.counts).reduce((a, b) => a + b, 0)} done${r.counts.FAILED ? `, ${r.counts.FAILED} failed` : ''}`}><Badge value={r.state} /></Row>) },
          { icon: Bug, title: 'Open bugs', total: d.bugs.open, to: '/bugs', all: 'See all bugs', add: !bugsReadOnly && 'Report', addState: { draft: {} }, empty: 'No open bugs.',
            rows: d.bugs.items.map((b) => <Row key={b.code} to={`/bugs/${b.code}`} title={b.title} code={b.code} note={label(b.status)}><Badge value={b.severity} /></Row>) },
          { icon: Rocket, title: 'Releases', total: d.releases.total, to: '/releases', all: 'See all releases', add: write && 'Add', addState: { create: true }, empty: 'No releases yet. A release shows if a version is safe to ship.',
            rows: d.releases.items.map((r) => <Row key={r.id} to={`/releases/${p.key}/${r.id}`} title={`Release ${r.name}`} note={r.targetDate && `planned for ${dateOnly(r.targetDate)}`}><Badge value={r.status} /></Row>) },
          { icon: FileText, title: 'Documents', total: d.documents.total, to: '/documents', all: 'See all documents', add: write && 'Upload', empty: 'No documents yet.',
            rows: d.documents.items.map((f) => <Row key={f.id} to="/documents" title={f.name} note={dateOnly(f.createdAt)}>{f.status === 'FAILED' && <Badge value="NOT_READABLE" />}</Row>) },
          { icon: Sparkles, title: 'My AI questions', total: d.conversations.total, to: '/ai-assistant', all: 'See all my conversations (only you can see them)', add: write && 'Ask', addState: { mode: 'chat' }, empty: 'You have not asked the AI assistant anything in this project yet. Only you can see your conversations.',
            rows: d.conversations.items.map((c) => <Row key={c.id} to="/ai-assistant" state={{ open: c.id }} title={c.title} note={dateTime(c.updatedAt)} />) },
          { icon: Webhook, title: 'API collections', total: d.collections.length, to: '/api-testing', all: 'Open API Testing', empty: 'No saved API requests yet.',
            rows: d.collections.map((c) => <Row key={c.name} to="/api-testing" title={c.name} note={[plural(c.requests, 'request'), c.lastRun && `last run ${dateTime(c.lastRun.createdAt)}`].filter(Boolean).join(' · ')}>{c.lastRun && <Badge value={c.lastRun.passed === c.lastRun.total ? 'PASSED' : 'FAILED'} />}</Row>) },
          { icon: Bot, title: 'Automation scripts', total: d.scripts.total, to: '/automation', all: 'Open Automation Lab', empty: 'No automation scripts yet.',
            rows: d.scripts.items.map((s) => <Row key={s.id} to="/automation" title={s.name} note={s.lastRun ? `last run ${dateTime(s.lastRun.createdAt)}` : 'not run yet'}>{s.lastRun && <Badge value={s.lastRun.state} />}</Row>) },
          { icon: Gauge, title: 'Performance tests', total: d.performance.total, to: '/performance', all: 'Open Performance Testing', empty: 'No performance tests run yet.',
            rows: d.performance.items.map((r) => <Row key={r.id} to="/performance" title={r.name} note={dateTime(r.createdAt)}><Badge value={r.state} /></Row>) },
          { icon: Compass, title: 'Exploratory sessions', total: d.sessions.total, to: '/sessions', all: 'See all sessions', empty: 'No exploratory sessions yet.',
            rows: d.sessions.items.map((s) => <Row key={s.code} to={`/sessions/${s.code}`} title={s.charter} code={s.code}><Badge value={s.state} /></Row>) },
          { icon: CalendarClock, title: 'Schedules', total: d.schedules.total, to: '/schedules', all: 'See all schedules', empty: 'No schedules yet. A schedule starts tests by itself on the days you choose.',
            rows: d.schedules.items.map((s) => <Row key={s.id} to="/schedules" title={s.name} note={s.enabled ? s.nextRunAt && `next run ${dateTime(s.nextRunAt)}` : 'paused'} />) },
          { icon: Database, title: 'Test data sets', total: d.dataSets.total, to: '/test-data', all: 'Open Test Data Generator', empty: 'No saved test data yet.',
            rows: d.dataSets.items.map((s) => <Row key={s.id} to="/test-data" title={s.name} note={plural(s.count, 'row')} />) },
        ];
        return (
          <>
            <section className="card space-y-4 !p-5" aria-label="Where this project stands">
              <CardTitle icon={ClipboardCheck} right={<Link className="text-sm font-medium text-brand hover:underline" to="/reports">Open full report</Link>}>Where this project stands</CardTitle>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[['Requirements with tests', d.requirements.total ? `${d.requirements.coveragePercent}%` : '–', `${d.requirements.covered} of ${d.requirements.total}`], ['Test cases run', d.testCases.total ? `${Math.round((run / d.testCases.total) * 100)}%` : '–', `${run} of ${d.testCases.total}`],
                  ['Passed, of those run', run ? `${Math.round((passed / run) * 100)}%` : '–', `${passed} of ${run}`], ['Open bugs', d.bugs.open, d.bugs.severities.CRITICAL ? `${d.bugs.severities.CRITICAL} critical` : 'none critical']].map(([name, value, note]) => (
                  <div key={name}><dt className="text-sm text-2">{name}</dt><dd className="kpi mt-1">{value}</dd><dd className="text-xs text-2">{note}</dd></div>
                ))}
              </dl>
              {d.testCases.total > 0 && <RunProgress counts={d.testCases.statuses} />}
            </section>

            <div className="gap-5 lg:columns-2">
              {parts.filter((x) => x.total > 0).map(({ rows, empty, ...x }) => <Part key={x.title} {...x}>{rows}</Part>)}
              <section className="card mb-5 break-inside-avoid !p-5 text-sm" aria-label="Members">
                <CardTitle icon={Users}>Members{team.data && <span className="font-normal text-2">({team.data.members.length})</span>}</CardTitle>
                <Async state={team}>{(t) => <ul className="max-h-72 overflow-y-auto">{t.members.map((m) => <li key={m.id} className="flex items-center gap-3 border-b border-theme py-2.5 last:border-0"><span className="min-w-0 flex-1 truncate font-medium">{m.name}</span><span className="text-2">{roleName(m.projectRole)}</span></li>)}</ul>}</Async>
              </section>
            </div>
            {parts.some((x) => !x.total) && <NotStarted parts={parts.filter((x) => !x.total)} />}

            <section className="card !p-5 text-sm" aria-label="Recent activity">
              <CardTitle icon={Activity}>Recent activity</CardTitle>
              {d.activity.length === 0 ? <p className="text-2">Nothing has happened here yet.</p> : <ul className="space-y-2.5">{d.activity.map((a) => <li key={a.id}>{plainText(a.message)}<span className="block text-xs text-2">{a.user.name}, {dateTime(a.createdAt)}</span></li>)}</ul>}
            </section>
          </>
        );
      }}</Async>
      {managing && <ProjectDialog project={p} onClose={() => { setManaging(false); team.reload(); }} onSaved={async () => { await projects.reload(); setManaging(false); }} onDeleted={async () => { selectProject(''); navigate('/projects'); await projects.reload(); }} />}
    </>
  );
}
