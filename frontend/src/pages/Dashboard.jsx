import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, ArrowRight, Bug, CheckCircle2, CircleDashed, ClipboardCheck, ClipboardList, Layers, ListOrdered, PieChart as PieIcon, Sparkles, XCircle, Zap } from 'lucide-react';
import { useApp } from '../App.jsx';
import { ErrorBoundary } from '../components/ErrorBoundary.jsx';
import { ProjectGrid } from '../components/ProjectCard.jsx';
import { FirstSteps, MyWork, ReleaseProgress } from '../components/MyWork.jsx';
import ReleaseBanner from '../components/ReleaseBanner.jsx';
import { Async, CardTitle, EmptyState, IconChip, useLoad } from '../components/ui.jsx';
import { label, dateTime, plainText } from '../lib/api.js';
import { chartTheme } from '../lib/theme.js';

const STATS = [
  ['Test cases', 'testCases', Layers, 'var(--m-testcases)'],
  ['Passed', 'passed', CheckCircle2, 'var(--st-passed)'],
  ['Failed', 'failed', XCircle, 'var(--st-failed)'],
  ['Blocked', 'blocked', AlertTriangle, 'var(--st-blocked)'],
  ['Not run', 'notRun', CircleDashed, 'var(--st-notrun)'],
  ['Open bugs', 'openBugs', Bug, 'var(--m-bugs)'],
];
const STATUS_KEYS = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'];
// Each action opens the form or tab it names. A tile that only opens a page would repeat the sidebar.
// "write" actions are hidden from viewers, who cannot use them.
const ACTIONS = [
  { to: '/test-cases', state: { create: true }, title: 'Add test case', hint: 'Opens the new test case form', icon: ClipboardCheck, color: 'var(--st-passed)', write: true },
  { to: '/bugs', state: { draft: {} }, title: 'Report a bug', hint: 'Opens the bug report form', icon: Bug, color: 'var(--m-bugs)', write: true },
  { to: '/ai-assistant', state: { mode: 'chat' }, title: 'Ask the AI', hint: 'Starts a question about testing', icon: Sparkles, color: 'var(--m-ai)', write: true },
  { to: '/requirements', state: { tab: 'first' }, title: 'What to test first', hint: 'Sorted by business risk and open results', icon: ListOrdered, color: 'var(--m-requirements)' },
];

function Distribution({ statuses }) {
  const data = STATUS_KEYS.map((k) => ({ key: k, name: label(k), value: statuses[k] || 0 }));
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:gap-8">
      <div className="relative size-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={total ? data : [{ key: 'EMPTY', value: 1 }]} dataKey="value" innerRadius="68%" outerRadius="100%" paddingAngle={total ? 2 : 0} stroke="none" isAnimationActive={false}>
              {(total ? data : [{ key: 'EMPTY' }]).map((d) => <Cell key={d.key} fill={d.key === 'EMPTY' ? 'var(--surface-2)' : chartTheme.status[d.key]} />)}
            </Pie>
            {total > 0 && <Tooltip contentStyle={chartTheme.tooltip} itemStyle={{ color: 'var(--text-2)' }} />}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <span className="kpi">{total}</span><span className="text-xs text-2">Total</span>
        </div>
      </div>
      <ul className="w-full space-y-2.5 text-sm">
        {data.map((d) => (
          <li key={d.key} className="flex items-center gap-2.5 border-b border-theme pb-2 last:border-0">
            <span className="size-2.5 rounded-full" style={{ background: chartTheme.status[d.key] }} aria-hidden="true" />
            <span className="flex-1">{d.name}</span>
            <span className="tabular-nums text-2">{d.value} ({total ? Math.round((d.value / total) * 100) : 0}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SeverityChart({ severities }) {
  const data = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((k) => ({ key: k, name: label(k), count: severities[k] || 0 }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, left: 4, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={chartTheme.grid} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} width={64} />
        <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={chartTheme.tooltip} itemStyle={{ color: 'var(--text-2)' }} />
        <Bar dataKey="count" name="Open bugs" radius={[0, 6, 6, 0]} maxBarSize={20} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.key} fill={chartTheme.status[d.key]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Says what was counted. A release counts only the tests in its own runs, so its number can be lower than the number of test cases. */
function scopeText(d, one) {
  const cases = `The latest result of ${d.totals.testCases === 1 ? 'the 1 test case' : `all ${d.totals.testCases} test cases`}${one ? ' in this project' : ''}.`;
  const release = one && d.releases[0];
  return release && release.total !== d.totals.testCases ? `${cases} “Is it safe to ship?” counts only the ${release.total} in the test runs of release ${release.name}.` : cases;
}

export default function Dashboard() {
  const { canCreate, projects, project } = useApp();
  // The numbers follow the project chosen at the top, so every number on the page is about the same project.
  const [all, setAll] = useState(false);
  const several = projects.data?.length > 1;
  const one = !all && project ? project : null;
  return (
    <>
      <ErrorBoundary part="Is it safe to ship"><ReleaseBanner /></ErrorBoundary>
      <ErrorBoundary part="Your projects"><ProjectGrid /></ErrorBoundary>
      <ErrorBoundary part="First steps"><FirstSteps /></ErrorBoundary>
      <ErrorBoundary part="My work"><MyWork /></ErrorBoundary>
      {/* The key starts afresh when the choice changes, so the numbers of one project never stand under the name of another. */}
      {(projects.data || projects.error) && <Numbers key={one?.id || 'all'} one={one} several={several} canCreate={canCreate}>
        {several && project && <div className="seg-group" role="radiogroup" aria-label="Which projects to count">
          {[[false, `Only ${project.key}`], [true, 'All my projects']].map(([value, text]) => <button key={text} role="radio" aria-checked={all === value} className={all === value ? 'seg-on' : 'seg'} onClick={() => setAll(value)}>{text}</button>)}
        </div>}
      </Numbers>}
    </>
  );
}

function Numbers({ one, several, canCreate, children }) {
  const state = useLoad(`/dashboard${one ? `?projectId=${one.id}` : ''}`);
  return (
      <Async state={state}>{(d) => (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0"><h2 className="text-xl font-semibold" data-testid="numbers-of">{one ? `Numbers for ${one.name}` : `Numbers for ${several ? `all ${d.totals.projects} projects together` : 'your projects'}`}</h2>
              <p className="text-sm text-2">{scopeText(d, one)}</p></div>
            {children}
          </div>
          <ErrorBoundary part="Release progress"><ReleaseProgress releases={d.releases} openRuns={d.openRuns} /></ErrorBoundary>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
            {STATS.map(([name, key, icon, color]) => (
              <div className="card !p-4" key={name} data-testid={`stat-${name}`}>
                <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-2">{name}</p><IconChip icon={icon} color={color} size={36} /></div>
                <p className="kpi mt-1.5 !text-[28px]">{d.totals[key]}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <section className="card !p-5 lg:col-span-3">
              <CardTitle icon={PieIcon} right={<span className="text-xs text-2">{one ? one.key : 'All projects'}, latest result of every test case</span>}>Test case status</CardTitle>
              <Distribution statuses={d.statuses} />
            </section>
            <section className="card !p-5 lg:col-span-2">
              <CardTitle icon={Bug} right={<Link to="/bugs" className="text-xs font-medium text-brand hover:underline">Open bugs</Link>}>Open bugs by severity</CardTitle>
              <SeverityChart severities={d.severities} />
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <section className="card !p-5 lg:col-span-2">
              <CardTitle icon={Activity} right={<Link to="/reports" className="flex items-center gap-1 text-xs font-medium text-brand hover:underline">View reports<ArrowRight size={13} /></Link>}>Recent activity</CardTitle>
              {d.activities.length === 0 ? (
                <EmptyState icon={ClipboardList}><p className="font-medium text-[color:var(--text)]">No recent activity</p>Your project and testing activity will appear here.</EmptyState>
              ) : (
                <ul className="max-h-80 space-y-3 overflow-y-auto pr-1 text-sm">{d.activities.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ background: 'var(--brand-soft)', color: 'var(--nav-active-text)' }}>{a.user.name[0]}</span>
                    <span className="min-w-0"><b className="font-medium">{a.user.name}</b> <span className="text-2">· {a.project.key}</span><span className="block">{plainText(a.message)}</span>
                      <span className="block text-xs text-2">{dateTime(a.createdAt)}</span></span>
                  </li>
                ))}</ul>
              )}
            </section>
            <section className="card flex flex-col !p-5 lg:col-span-3">
              <CardTitle icon={Zap}>Quick actions</CardTitle>
              <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-3">
                {ACTIONS.filter((a) => !a.write || canCreate).map(({ to, state: linkState, title, hint, icon: Icon, color }) => (
                  <Link key={to} to={to} state={linkState} className="tile card-hover flex flex-col !p-4">
                    <IconChip icon={Icon} color={color} />
                    <p className="mt-3 text-sm font-semibold text-[color:var(--heading)]">{title}</p>
                    <p className="text-sm text-2">{hint}</p>
                  </Link>
                ))}
              </div>
            </section>
          </div>

        </div>
      )}</Async>
  );
}
