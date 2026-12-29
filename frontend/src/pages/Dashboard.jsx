import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, ArrowRight, Bug, ChartColumn, CheckCircle2, ClipboardCheck, ClipboardList, FolderKanban, Layers, PieChart as PieIcon, Play, Plus, Sparkles, Webhook, XCircle, Zap } from 'lucide-react';
import { useApp } from '../App.jsx';
import { FlightBanner } from '../components/FlightArt.jsx';
import { Async, CardTitle, EmptyState, IconChip, useLoad } from '../components/ui.jsx';
import { label } from '../lib/api.js';
import { chartTheme } from '../lib/theme.js';

const STATS = [
  ['Projects', 'projects', FolderKanban, 'var(--m-projects)'],
  ['Test cases', 'testCases', Layers, 'var(--m-testcases)'],
  ['Passed', 'passed', CheckCircle2, 'var(--st-passed)'],
  ['Failed', 'failed', XCircle, 'var(--st-failed)'],
  ['Blocked', 'blocked', AlertTriangle, 'var(--st-blocked)'],
  ['Open bugs', 'openBugs', Bug, 'var(--m-bugs)'],
];
const STATUS_KEYS = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'];
const ACTIONS = [
  ['/projects', 'New project', 'Create a testing project', Plus, 'var(--m-projects)'],
  ['/test-cases', 'Add test case', 'Write or import test cases', ClipboardCheck, 'var(--st-passed)'],
  ['/api-testing', 'Test an API', 'Send a request with checks', Webhook, 'var(--m-api)'],
  ['/automation', 'Run automation', 'Playwright scripts and reports', Play, 'var(--m-automation)'],
  ['/ai-assistant', 'Ask the AI', 'Generate tests and documents', Sparkles, 'var(--m-ai)'],
  ['/requirements', 'Check coverage', 'Traceability matrix', ClipboardList, 'var(--m-requirements)'],
];

function StatusChart({ statuses }) {
  const data = STATUS_KEYS.map((k) => ({ key: k, name: label(k), count: statuses[k] || 0 }));
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={data} margin={{ top: 6, right: 4, left: -14, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={chartTheme.grid} />
        <XAxis dataKey="name" tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={{ stroke: chartTheme.grid }} tickLine={false} interval={0} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} width={40} />
        <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={chartTheme.tooltip} labelStyle={{ color: 'var(--text)', fontWeight: 600 }} itemStyle={{ color: 'var(--text-2)' }} />
        <Bar dataKey="count" name="Test cases" radius={[6, 6, 0, 0]} maxBarSize={40} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.key} fill={chartTheme.status[d.key]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function Distribution({ statuses }) {
  const data = STATUS_KEYS.map((k) => ({ key: k, name: label(k), value: statuses[k] || 0 }));
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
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

/** Share of executed test cases whose latest result is a pass (the same rule as Reports). */
function PassRate({ statuses }) {
  const executed = STATUS_KEYS.reduce((n, k) => n + (k === 'NOT_RUN' ? 0 : statuses[k] || 0), 0);
  const rate = executed ? Math.round(((statuses.PASSED || 0) / executed) * 100) : 0;
  const C = 2 * Math.PI * 42;
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-white/20 bg-[#1B1D4D]/80 p-3 pr-5">
      <svg viewBox="0 0 100 100" className="size-[84px] shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r="42" fill="none" stroke="#fff" strokeOpacity=".16" strokeWidth="9" />
        {rate > 0 && <circle cx="50" cy="50" r="42" fill="none" stroke="#6FE0B0" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(rate / 100) * C} ${C}`} />}
      </svg>
      <div>
        <p className="kpi !text-white">{executed ? `${rate}%` : 'No runs'}</p>
        <p className="text-[13px] font-medium text-white">Pass rate</p>
        <p className="text-[13px] text-white/85">{executed} executed so far</p>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const state = useLoad('/dashboard');
  const { user, readOnly } = useApp();
  return (
    <>
      <section className="hero rounded-2xl px-5 py-6 shadow-[var(--shadow-md)] sm:px-8 sm:py-7">
        <FlightBanner className="absolute inset-y-0 right-0 h-full w-full md:w-[78%]" wideOnly />
        <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-5">
          <div className="max-w-md">
            <h1 className="page-title !text-[28px] !leading-9 !text-white">Dashboard</h1>
            <p className="mt-1 text-[15px] text-white/90">Welcome back, {user.name.split(' ')[0]}! Here’s your testing overview.</p>
            {!readOnly && <Link to="/projects" className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-medium text-[#3B30B8] transition-colors hover:bg-[#ECE9FF]"><Plus size={16} />New project</Link>}
          </div>
          {state.data && <PassRate statuses={state.data.statuses} />}
        </div>
      </section>
      <Async state={state}>{(d) => (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
            {STATS.map(([name, key, icon, color]) => (
              <div className="card !p-4" key={name} data-testid={`stat-${name}`}>
                <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-2">{name}</p><IconChip icon={icon} color={color} size={36} /></div>
                <p className="kpi mt-1.5 !text-[30px]">{d.totals[key]}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <section className="card !p-5 lg:col-span-3">
              <CardTitle icon={ChartColumn} right={<span className="text-xs text-2">Latest result of every test case</span>}>Test case status</CardTitle>
              <StatusChart statuses={d.statuses} />
            </section>
            <section className="card !p-5 lg:col-span-2">
              <CardTitle icon={PieIcon}>Test case distribution</CardTitle>
              <Distribution statuses={d.statuses} />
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
                    <span className="grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold" style={{ background: 'var(--brand-soft)', color: 'var(--nav-active-text)' }}>{a.user.name[0]}</span>
                    <span className="min-w-0"><b className="font-medium">{a.user.name}</b> <span className="text-2">· {a.project.key}</span><span className="block">{a.message}</span>
                      <span className="block text-xs text-2">{new Date(a.createdAt).toLocaleString()}</span></span>
                  </li>
                ))}</ul>
              )}
            </section>
            <section className="card flex flex-col !p-5 lg:col-span-3">
              <CardTitle icon={Zap}>Quick actions</CardTitle>
              <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-3 md:grid-cols-3">
                {ACTIONS.map(([to, title, hint, Icon, color]) => (
                  <Link key={to} to={to} className="tile card-hover flex flex-col !p-4">
                    <IconChip icon={Icon} color={color} />
                    <p className="mt-3 text-sm font-semibold text-[color:var(--heading)]">{title}</p>
                    <p className="text-[13px] text-2">{hint}</p>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <section className="card !p-0 self-start lg:col-span-3">
              <div className="flex items-center justify-between px-5 pb-3 pt-5"><h2 className="flex items-center gap-2 text-[15px] font-semibold"><FolderKanban size={18} className="text-brand" />Project-wise testing</h2>
                <Link to="/projects" className="text-xs font-medium text-brand hover:underline">All projects</Link></div>
              {d.projects.length === 0 ? <p className="px-5 pb-5 text-sm text-2">No projects yet.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full"><thead><tr>{['Project', 'Total', 'Passed', 'Failed'].map((h) => <th className="th" key={h}>{h}</th>)}</tr></thead>
                    <tbody>{d.projects.map((p) => (
                      <tr key={p.id}><td className="td font-medium">{p.name}</td>
                        <td className="td tabular-nums">{Object.values(p.statuses).reduce((a, b) => a + b, 0)}</td>
                        <td className="td tabular-nums" style={{ color: 'var(--st-passed)' }}>{p.statuses.PASSED || 0}</td>
                        <td className="td tabular-nums" style={{ color: 'var(--st-failed)' }}>{p.statuses.FAILED || 0}</td></tr>
                    ))}</tbody></table>
                </div>
              )}
              <p className="border-t border-theme px-5 py-3 text-sm text-2">API test runs: <b style={{ color: 'var(--st-passed)' }}>{d.api.passed} passed</b>, <b style={{ color: 'var(--st-failed)' }}>{d.api.failed} failed</b></p>
            </section>
            <section className="card !p-5 lg:col-span-2">
              <CardTitle icon={Bug} right={<Link to="/bugs" className="text-xs font-medium text-brand hover:underline">Open bugs</Link>}>Open bugs by severity</CardTitle>
              <SeverityChart severities={d.severities} />
            </section>
          </div>
        </div>
      )}</Async>
    </>
  );
}
