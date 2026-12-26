import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Async, useLoad } from '../components/ui.jsx';
import { label } from '../lib/api.js';

const COLORS = { PASSED: '#059669', FAILED: '#dc2626', BLOCKED: '#d97706', SKIPPED: '#64748b', NOT_RUN: '#94a3b8',
  CRITICAL: '#991b1b', HIGH: '#dc2626', MEDIUM: '#d97706', LOW: '#64748b' };

function Chart({ title, keys, values }) {
  const data = keys.map((k) => ({ key: k, name: label(k), count: values[k] || 0 }));
  return (
    <section className="card">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
          <XAxis dataKey="name" fontSize={12} />
          <YAxis allowDecimals={false} fontSize={12} width={30} />
          <Tooltip cursor={{ opacity: 0.1 }} contentStyle={{ color: '#0f172a' }} />
          <Bar dataKey="count" isAnimationActive={false}>{data.map((d) => <Cell key={d.key} fill={COLORS[d.key]} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
}

export default function Dashboard() {
  const state = useLoad('/dashboard');
  return (
    <>
      <h1 className="text-xl font-bold">Dashboard</h1>
      <Async state={state}>{(d) => (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {[['Projects', d.totals.projects], ['Test cases', d.totals.testCases], ['Passed', d.totals.passed],
              ['Failed', d.totals.failed], ['Blocked', d.totals.blocked], ['Open bugs', d.totals.openBugs]].map(([name, value]) => (
              <div className="card" key={name} data-testid={`stat-${name}`}>
                <p className="text-xs text-slate-500">{name}</p><p className="text-2xl font-bold">{value}</p>
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Chart title="Test case status" keys={['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN']} values={d.statuses} />
            <Chart title="Open bugs by severity" keys={['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']} values={d.severities} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card overflow-x-auto">
              <h2 className="mb-2 font-semibold">Project-wise testing</h2>
              {d.projects.length === 0 ? <p className="text-sm text-slate-500">No projects yet.</p> : (
                <table className="w-full"><thead><tr>{['Project', 'Total', 'Passed', 'Failed'].map((h) => <th className="th" key={h}>{h}</th>)}</tr></thead>
                  <tbody>{d.projects.map((p) => (
                    <tr key={p.id}><td className="td">{p.name}</td>
                      <td className="td">{Object.values(p.statuses).reduce((a, b) => a + b, 0)}</td>
                      <td className="td">{p.statuses.PASSED || 0}</td><td className="td">{p.statuses.FAILED || 0}</td></tr>
                  ))}</tbody></table>
              )}
              <p className="mt-3 text-sm text-slate-500">API test runs: {d.api.passed} passed, {d.api.failed} failed</p>
            </section>
            <section className="card">
              <h2 className="mb-2 font-semibold">Recent activity</h2>
              {d.activities.length === 0 ? <p className="text-sm text-slate-500">Nothing has happened yet.</p> : (
                <ul className="space-y-2 text-sm">{d.activities.map((a) => (
                  <li key={a.id}><b>{a.user.name}</b> · {a.project.key} · {a.message}
                    <span className="block text-xs text-slate-500">{new Date(a.createdAt).toLocaleString()}</span></li>
                ))}</ul>
              )}
            </section>
          </div>
        </div>
      )}</Async>
    </>
  );
}
