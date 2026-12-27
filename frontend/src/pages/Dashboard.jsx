import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, ArrowRight, Bug, ChartColumn, CheckCircle2, ClipboardCheck, ClipboardList, FolderKanban, Layers, PieChart as PieIcon, Play, Plus, Sparkles, Webhook, XCircle, Zap } from 'lucide-react';
import { useApp } from '../App.jsx';
import { Async, useLoad } from '../components/ui.jsx';
import { label } from '../lib/api.js';
import { chartTheme } from '../lib/theme.js';

const tint = (c, pct = 9) => ({
  background: `linear-gradient(135deg, color-mix(in oklab, ${c} ${pct}%, var(--card)) 0%, var(--card) 70%)`,
  borderColor: `color-mix(in oklab, ${c} 16%, var(--border))`,
});
const IconBox = ({ icon: Icon, color, size = 44 }) => (
  <span className="grid shrink-0 place-items-center rounded-xl" style={{ width: size, height: size, color, background: `color-mix(in oklab, ${color} 14%, var(--card))` }}><Icon size={size * 0.48} strokeWidth={1.9} /></span>
);
const CardTitle = ({ icon: Icon, children, right }) => (
  <div className="mb-3 flex items-center justify-between gap-2">
    <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Icon size={18} className="text-brand" />{children}</h2>{right}
  </div>
);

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
        <CartesianGrid vertical={false} stroke={chartTheme.grid} strokeDasharray="4 4" />
        <XAxis dataKey="name" tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={{ stroke: chartTheme.grid }} tickLine={false} interval={0} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} width={40} />
        <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={chartTheme.tooltip} labelStyle={{ color: 'var(--text)', fontWeight: 600 }} itemStyle={{ color: 'var(--text-2)' }} />
        <Bar dataKey="count" name="Test cases" radius={[8, 8, 0, 0]} maxBarSize={46} isAnimationActive={false}>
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
    <div className="flex flex-col items-center gap-5 sm:flex-row">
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
          <span className="kpi">{total}</span><span className="text-xs text-slate-500">Total</span>
        </div>
      </div>
      <ul className="w-full space-y-2.5 text-sm">
        {data.map((d) => (
          <li key={d.key} className="flex items-center gap-2.5 border-b border-theme pb-2 last:border-0">
            <span className="size-2.5 rounded-full" style={{ background: chartTheme.status[d.key] }} aria-hidden="true" />
            <span className="flex-1">{d.name}</span>
            <span className="tabular-nums text-slate-500">{d.value} ({total ? Math.round((d.value / total) * 100) : 0}%)</span>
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
        <CartesianGrid horizontal={false} stroke={chartTheme.grid} strokeDasharray="4 4" />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} width={64} />
        <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={chartTheme.tooltip} itemStyle={{ color: 'var(--text-2)' }} />
        <Bar dataKey="count" name="Open bugs" radius={[0, 8, 8, 0]} maxBarSize={26} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.key} fill={chartTheme.status[d.key]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function Dashboard() {
  const state = useLoad('/dashboard');
  const { user, readOnly } = useApp();
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title !text-[28px]">Dashboard</h1>
          <p className="mt-0.5 text-[15px] text-slate-500">Welcome back, {user.name.split(' ')[0]}! Here’s your testing overview.</p>
        </div>
        {!readOnly && <Link to="/projects" className="btn-primary"><Plus size={16} />New project</Link>}
      </div>
      <Async state={state}>{(d) => (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3">
            {STATS.map(([name, key, Icon, color]) => (
              <div className="card card-hover flex items-center gap-4 !p-5" key={name} data-testid={`stat-${name}`} style={tint(color)}>
                <IconBox icon={Icon} color={color} />
                <div className="min-w-0"><p className="text-sm text-slate-500">{name}</p><p className="kpi">{d.totals[key]}</p></div>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <section className="card !p-5 lg:col-span-3">
              <CardTitle icon={ChartColumn} right={<span className="text-xs text-slate-500">Latest result of every test case</span>}>Test case status</CardTitle>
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
                <div className="py-8 text-center"><ClipboardList size={36} className="mx-auto text-slate-300" strokeWidth={1.5} /><p className="mt-2 font-medium">No recent activity</p>
                  <p className="text-sm text-slate-500">Your project and testing activity will appear here.</p></div>
              ) : (
                <ul className="max-h-80 space-y-3 overflow-y-auto pr-1 text-sm">{d.activities.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold" style={{ background: 'var(--brand-soft)', color: 'var(--nav-active-text)' }}>{a.user.name[0]}</span>
                    <span className="min-w-0"><b className="font-medium">{a.user.name}</b> <span className="text-slate-500">· {a.project.key}</span><span className="block">{a.message}</span>
                      <span className="block text-xs text-slate-500">{new Date(a.createdAt).toLocaleString()}</span></span>
                  </li>
                ))}</ul>
              )}
            </section>
            <section className="card !p-5 lg:col-span-3">
              <CardTitle icon={Zap}>Quick actions</CardTitle>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {ACTIONS.map(([to, title, hint, Icon, color]) => (
                  <Link key={to} to={to} className="group rounded-xl border p-4 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-md)]" style={tint(color, 12)}>
                    <Icon size={22} style={{ color }} strokeWidth={1.9} />
                    <p className="mt-3 text-sm font-semibold">{title}</p>
                    <p className="text-xs text-slate-500">{hint}</p>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <section className="card !p-0 self-start lg:col-span-3">
              <div className="flex items-center justify-between px-5 pb-3 pt-5"><h2 className="flex items-center gap-2 text-[15px] font-semibold"><FolderKanban size={18} className="text-brand" />Project-wise testing</h2>
                <Link to="/projects" className="text-xs font-medium text-brand hover:underline">All projects</Link></div>
              {d.projects.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No projects yet.</p> : (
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
              <p className="border-t border-theme px-5 py-3 text-sm text-slate-500">API test runs: <b style={{ color: 'var(--st-passed)' }}>{d.api.passed} passed</b>, <b style={{ color: 'var(--st-failed)' }}>{d.api.failed} failed</b></p>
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
