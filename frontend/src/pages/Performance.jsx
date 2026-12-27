import { useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTheme } from '../lib/theme.js';
import { Download, Gauge, Play, Save, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { download, rowsToCsv } from '../lib/exporters.js';
import { Async, Badge, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const PRESETS = {
  Smoke: { stages: [{ durationSec: 10, target: 1 }], thresholds: { p95Ms: 1000, errorRatePct: 1 } },
  Load: { stages: [{ durationSec: 10, target: 10 }, { durationSec: 20, target: 10 }, { durationSec: 5, target: 0 }], thresholds: { p95Ms: 500, errorRatePct: 1 } },
  Stress: { stages: [{ durationSec: 10, target: 10 }, { durationSec: 10, target: 25 }, { durationSec: 10, target: 40 }, { durationSec: 10, target: 0 }], thresholds: { p95Ms: 1500, errorRatePct: 5 } },
  Spike: { stages: [{ durationSec: 5, target: 2 }, { durationSec: 2, target: 40 }, { durationSec: 10, target: 40 }, { durationSec: 3, target: 2 }, { durationSec: 5, target: 2 }], thresholds: { p95Ms: 2000, errorRatePct: 5 } },
};
const STATE_BADGE = { PASSED: 'PASSED', FAILED: 'FAILED', ERROR: 'FAILED', TIMEOUT: 'BLOCKED', QUEUED: 'NOT_RUN', RUNNING: 'NOT_RUN' };

function Chart({ data, lines, unit, height = 200 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data}>
        <CartesianGrid vertical={false} stroke={chartTheme.grid} />
        <XAxis dataKey="second" tick={{ fontSize: 11, fill: chartTheme.text }} axisLine={false} tickLine={false} tickFormatter={(s) => `${s}s`} />
        <YAxis tick={{ fontSize: 11, fill: chartTheme.text }} axisLine={false} tickLine={false} width={44} unit={unit} />
        {lines.some(([key]) => key === 'vus') && <YAxis yAxisId="vus" orientation="right" tick={{ fontSize: 11, fill: chartTheme.text }} axisLine={false} tickLine={false} width={30} allowDecimals={false} />}
        <Tooltip contentStyle={chartTheme.tooltip} labelStyle={{ color: 'var(--text)', fontWeight: 600 }} labelFormatter={(s) => `${s}s`} />
        <Legend wrapperStyle={{ fontSize: 12, color: 'var(--text-2)' }} iconType="circle" iconSize={8} />
        {lines.map(([key, name, color]) => <Line key={key} {...(key === 'vus' && { yAxisId: 'vus', strokeDasharray: '4 3' })} type="monotone" dataKey={key} name={name} stroke={color} dot={false} isAnimationActive={false} strokeWidth={2} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export default function Performance() {
  const { project, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}/performance`;
  const status = useLoad(`${base}/status`);
  const tests = useLoad(`${base}/tests`);
  const runs = useLoad(`${base}/runs`);
  const [cfg, setCfg] = useState(null);
  const [runId, setRunId] = useState(null);
  useEffect(() => {
    if (status.data && !cfg) setCfg({ name: 'Products API – load', url: `${status.data.demoUrl}api/products`, method: 'GET', headers: [], body: '', thinkTimeMs: 0, timeoutMs: 10000, engine: 'auto', ...structuredClone(PRESETS.Load) });
  }, [status.data, cfg]);
  if (!cfg) return <p className="text-sm text-slate-500">Loading…</p>;

  const set = (patch) => setCfg((c) => ({ ...c, ...patch }));
  const setStage = (i, patch) => set({ stages: cfg.stages.map((s, n) => (n === i ? { ...s, ...patch } : s)) });
  const body = () => ({ ...cfg, stages: cfg.stages.map((s) => ({ durationSec: Number(s.durationSec), target: Number(s.target) })),
    thinkTimeMs: Number(cfg.thinkTimeMs), timeoutMs: Number(cfg.timeoutMs),
    thresholds: Object.fromEntries(Object.entries(cfg.thresholds).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => [k, Number(v)])) });
  const run = async () => { try { const r = await api(`${base}/run`, { method: 'POST', body: body() }); setRunId(r.id); } catch (err) { toast(err.message, 'error'); } };
  const save = async () => { try { await api(`${base}/tests`, { method: 'POST', body: body() }); toast('Test saved'); tests.reload(); } catch (err) { toast(err.message, 'error'); } };
  const k6 = async () => {
    try {
      const res = await fetch(`/api${base}/k6-script`, { method: 'POST', headers: { 'X-Requested-With': 'testpilot', 'Content-Type': 'application/json' }, body: JSON.stringify(body()) });
      if (!res.ok) throw new Error((await res.json()).message);
      download(await res.blob(), `${cfg.name.replace(/[^\w-]+/g, '-').toLowerCase()}.k6.js`);
    } catch (err) { toast(err.message, 'error'); }
  };
  const total = cfg.stages.reduce((s, st) => s + Number(st.durationSec || 0), 0);
  const profile = [{ second: 0, vus: 0 }];
  cfg.stages.reduce((t, s) => { profile.push({ second: t + Number(s.durationSec), vus: Number(s.target) }); return t + Number(s.durationSec); }, 0);
  const st = status.data;

  return (
    <div className="space-y-4">
      <ModuleTitle>Performance Testing Lab</ModuleTitle>
      <p className="text-sm text-slate-500">Engine: {st.k6 === 'installed' ? 'k6 (installed)' : 'built-in load engine (k6 not installed, scripts can still be downloaded)'} · limits {st.maxVus} virtual users, {st.maxDurationSec}s · allowed targets: {st.allowedTargets.join(', ')}. Only load-test systems you own.</p>

      <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
        <section className="card space-y-3">
          <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">Test type:</span>
            {Object.keys(PRESETS).map((p) => <button key={p} className="btn" onClick={() => set({ ...structuredClone(PRESETS[p]), name: `${cfg.name.split(' – ')[0]} – ${p.toLowerCase()}` })}>{p}</button>)}
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <input className="input" aria-label="Test name" value={cfg.name} onChange={(e) => set({ name: e.target.value })} />
            <select className="input" aria-label="Engine" value={cfg.engine} onChange={(e) => set({ engine: e.target.value })}>
              <option value="auto">Auto engine</option><option value="builtin">Built-in</option><option value="k6" disabled={st.k6 !== 'installed'}>k6</option></select>
          </div>
          <div className="grid gap-2 sm:grid-cols-[7rem_1fr]">
            <select className="input" aria-label="HTTP method" value={cfg.method} onChange={(e) => set({ method: e.target.value })}>{['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => <option key={m}>{m}</option>)}</select>
            <input className="input font-mono text-xs" aria-label="Target URL" value={cfg.url} onChange={(e) => set({ url: e.target.value })} />
          </div>
          {!['GET', 'HEAD'].includes(cfg.method) && <textarea className="input font-mono text-xs" rows={3} aria-label="Request body" placeholder='{"key": "value"}' value={cfg.body} onChange={(e) => set({ body: e.target.value })} />}
          <div>
            <h2 className="mb-1 text-sm font-semibold">Stages (virtual users ramp linearly to each target) · total {total}s</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1">
                {cfg.stages.map((s, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className="w-6 text-slate-500">{i + 1}.</span>
                    <input className="input !w-20" type="number" min={1} aria-label={`Stage ${i + 1} duration`} value={s.durationSec} onChange={(e) => setStage(i, { durationSec: e.target.value })} />s to
                    <input className="input !w-20" type="number" min={0} aria-label={`Stage ${i + 1} virtual users`} value={s.target} onChange={(e) => setStage(i, { target: e.target.value })} />VUs
                    <button className="btn !px-2" aria-label={`Remove stage ${i + 1}`} disabled={cfg.stages.length === 1} onClick={() => set({ stages: cfg.stages.filter((_, n) => n !== i) })}><Trash2 size={12} /></button>
                  </div>
                ))}
                <button className="btn" onClick={() => set({ stages: [...cfg.stages, { durationSec: 10, target: 5 }] })} disabled={cfg.stages.length >= 10}>Add stage</button>
              </div>
              <ResponsiveContainer width="100%" height={120}>
                <LineChart data={profile}><XAxis dataKey="second" type="number" fontSize={10} unit="s" domain={[0, 'dataMax']} /><YAxis fontSize={10} width={30} />
                  <Line dataKey="vus" name="Virtual users" stroke="var(--chart-1)" dot isAnimationActive={false} /></LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex flex-col gap-1">Think time (ms)<input className="input !w-28" type="number" min={0} value={cfg.thinkTimeMs} onChange={(e) => set({ thinkTimeMs: e.target.value })} aria-label="Think time" /></label>
            <label className="flex flex-col gap-1">Pass if p95 below (ms)<input className="input !w-28" type="number" value={cfg.thresholds.p95Ms ?? ''} onChange={(e) => set({ thresholds: { ...cfg.thresholds, p95Ms: e.target.value } })} aria-label="p95 threshold" /></label>
            <label className="flex flex-col gap-1">and errors below (%)<input className="input !w-28" type="number" value={cfg.thresholds.errorRatePct ?? ''} onChange={(e) => set({ thresholds: { ...cfg.thresholds, errorRatePct: e.target.value } })} aria-label="Error rate threshold" /></label>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={run}><Play size={16} />Run test</button>
              <button className="btn" onClick={save}><Save size={16} />Save test</button>
              <button className="btn" onClick={k6}><Download size={16} />Download k6 script</button>
            </div>
          )}
        </section>
        <aside className="space-y-4">
          <section className="card">
            <h2 className="mb-2 text-sm font-semibold">Saved tests</h2>
            <Async state={tests} isEmpty={(d) => !d.length} empty="No saved tests.">{(list) => (
              <ul className="space-y-1 text-sm">{list.map((t) => (
                <li key={t.id} className="flex items-center gap-1"><button className="flex-1 truncate text-left hover:underline" onClick={() => setCfg({ ...t.config, thresholds: t.config.thresholds || {} })}>{t.name}</button>
                  {!readOnly && <button className="btn-danger !px-2 !py-1" aria-label={`Delete ${t.name}`} onClick={async () => { if (await confirm(`Delete "${t.name}"?`)) { await api(`${base}/tests/${t.id}`, { method: 'DELETE' }); tests.reload(); } }}><Trash2 size={12} /></button>}</li>
              ))}</ul>
            )}</Async>
          </section>
          <section className="card">
            <h2 className="mb-2 text-sm font-semibold">Recent runs</h2>
            <Async state={runs} isEmpty={(d) => !d.length} empty="No runs yet.">{(list) => (
              <ul className="space-y-1 text-sm">{list.map((r) => (
                <li key={r.id}><button className="flex w-full items-center gap-2 text-left hover:underline" onClick={() => setRunId(r.id)}><Badge value={STATE_BADGE[r.state]} />
                  <span className="flex-1 truncate">{r.name}</span><span className="text-xs text-slate-500">{r.summary ? `${r.summary.p95Ms} ms` : ''}</span></button></li>
              ))}</ul>
            )}</Async>
          </section>
        </aside>
      </div>
      {runId && <RunView base={base} runId={runId} onDone={() => runs.reload()} />}
    </div>
  );
}

function RunView({ base, runId, onDone }) {
  const [run, setRun] = useState(null);
  useEffect(() => {
    let stop = false; let timer;
    const poll = async () => {
      try {
        const r = await api(`${base}/runs/${runId}`);
        if (stop) return;
        setRun(r);
        if (['QUEUED', 'RUNNING'].includes(r.state)) timer = setTimeout(poll, 1000); else onDone();
      } catch { if (!stop) timer = setTimeout(poll, 2000); }
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!run) return <div className="card animate-pulse text-sm text-slate-500">Loading run…</div>;
  const s = run.summary;
  const active = ['QUEUED', 'RUNNING'].includes(run.state);
  const total = run.config.stages.reduce((a, st) => a + st.durationSec, 0);
  return (
    <section className="card space-y-4" data-testid="perf-run">
      <div className="flex flex-wrap items-center gap-2">
        <Gauge size={18} /><h2 className="font-semibold">{run.name}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${run.state === 'PASSED' ? 'bg-emerald-100 text-emerald-800' : active ? 'bg-sky-100 text-sky-800' : 'bg-red-600 text-white'}`} data-testid="perf-state">{run.state}</span>
        <span className="text-sm text-slate-500">{run.engine ? `engine: ${run.engine}` : ''}{active ? ` · ${run.timeline.length}s of ${total}s` : ''}</span>
        {!active && run.timeline.length > 0 && <button className="btn ml-auto" onClick={() => download(new Blob([rowsToCsv(run.timeline)], { type: 'text/csv' }), `${run.name.replace(/[^\w-]+/g, '-')}-timeline.csv`)}>Timeline CSV</button>}
        {!active && s && <button className="btn" onClick={() => download(new Blob([JSON.stringify({ name: run.name, config: run.config, engine: run.engine, summary: s, checks: run.checks, timeline: run.timeline }, null, 2)], { type: 'application/json' }), `${run.name.replace(/[^\w-]+/g, '-')}-report.json`)}>Report JSON</button>}
      </div>
      {run.error && <p className="text-sm text-red-600">{run.error}</p>}
      {s && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8" data-testid="perf-summary">
          {[['Requests', s.totalRequests], ['Req/s', s.rps], ['Avg', `${s.avgMs} ms`], ['Median', `${s.medMs} ms`], ['p90', `${s.p90Ms} ms`], ['p95', `${s.p95Ms} ms`], ['p99', `${s.p99Ms} ms`], ['Max', `${s.maxMs} ms`],
            ['Errors', `${s.errorRatePct}%`], ['Failed', s.failedRequests], ['Peak VUs', s.maxVus], ['Throughput', `${s.throughputKBps} KB/s`]].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-slate-200 p-2 dark:border-slate-800"><p className="text-xs text-slate-500">{k}</p><p className="font-semibold">{v}</p></div>
          ))}
        </div>
      )}
      {run.checks?.length > 0 && (
        <ul className="space-y-1 text-sm">{run.checks.map((c) => <li key={c.name} className={c.passed ? 'text-emerald-700' : 'text-red-600'}>{c.passed ? '✓' : '✗'} {c.name}: {c.actual} (needed {c.limit})</li>)}</ul>
      )}
      {run.timeline.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div><h3 className="text-sm font-semibold">Response time per second</h3><Chart data={run.timeline} unit="ms" lines={[['avgMs', 'Average', 'var(--chart-1)'], ['p95Ms', 'p95', 'var(--chart-4)']]} /></div>
          <div><h3 className="text-sm font-semibold">Requests and errors per second (virtual users on the right axis)</h3><Chart data={run.timeline} lines={[['requests', 'Requests', 'var(--chart-2)'], ['errors', 'Errors', 'var(--chart-4)'], ['vus', 'Virtual users', 'var(--chart-5)']]} /></div>
        </div>
      )}
      {s?.statusCodes && <p className="text-xs text-slate-500">Status codes: {Object.entries(s.statusCodes).map(([k, v]) => `${k === '0' ? 'no response' : k} × ${v}`).join(', ')}</p>}
    </section>
  );
}
