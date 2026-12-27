import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Play, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, Badge, Modal, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const STATE_BADGE = { PASSED: 'PASSED', FAILED: 'FAILED', ERROR: 'FAILED', TIMEOUT: 'BLOCKED', QUEUED: 'NOT_RUN', RUNNING: 'NOT_RUN' };
const NEW_SCRIPT = { name: '', code: "import { test, expect } from '@playwright/test';\n\ntest('my first test', async ({ page }) => {\n  await page.goto('index.html');\n  await expect(page.getByRole('heading', { name: 'Welcome to Demo Shop' })).toBeVisible();\n});\n" };

export default function Automation() {
  const { project, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}/automation`;
  const status = useLoad(`${base}/status`);
  const scripts = useLoad(`${base}/scripts`);
  const [editing, setEditing] = useState(null);
  const [problems, setProblems] = useState([]);
  const [runId, setRunId] = useState(null);
  const [aiOpen, setAiOpen] = useState(false);
  const history = useLoad(editing?.id ? `${base}/runs?scriptId=${editing.id}` : `${base}/runs`);

  const open = async (s) => {
    try { const full = await api(`${base}/scripts/${s.id}`); setEditing(full); setProblems(full.problems); setRunId(null); } catch (err) { toast(err.message, 'error'); }
  };
  const save = async () => {
    try {
      const saved = await api(editing.id ? `${base}/scripts/${editing.id}` : `${base}/scripts`, { method: editing.id ? 'PUT' : 'POST', body: { name: editing.name, code: editing.code } });
      setEditing(saved); setProblems(saved.problems); scripts.reload();
      toast(saved.problems.length ? 'Saved, but the script has problems to fix before it can run' : 'Script saved', saved.problems.length ? 'error' : 'success');
      return saved;
    } catch (err) { toast(err.message, 'error'); return null; }
  };
  const run = async () => {
    const saved = await save();
    if (!saved || saved.problems.length) return;
    try { const r = await api(`${base}/scripts/${saved.id}/run`, { method: 'POST' }); setRunId(r.id); } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async () => {
    if (!(await confirm(`Delete script "${editing.name}"? Its past runs are kept.`))) return;
    try { await api(`${base}/scripts/${editing.id}`, { method: 'DELETE' }); setEditing(null); scripts.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const addExamples = async () => {
    try { const { added } = await api(`${base}/scripts/examples`, { method: 'POST' }); toast(added ? `Added ${added} example scripts` : 'Examples are already there'); scripts.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const onTab = (e) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.target; const { selectionStart: a, selectionEnd: b } = el;
    const code = `${editing.code.slice(0, a)}  ${editing.code.slice(b)}`;
    setEditing({ ...editing, code });
    requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 2; });
  };

  const st = status.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Automation Lab</ModuleTitle>
        <a className="btn" href="/demo/" target="_blank" rel="noreferrer"><ExternalLink size={16} />Open Demo Shop</a>
        {!readOnly && <button className="btn" onClick={addExamples}>Add example scripts</button>}
        {!readOnly && <button className="btn" onClick={() => setAiOpen(true)}><Sparkles size={16} />Write with AI</button>}
        {!readOnly && <button className="btn-primary" onClick={() => { setEditing({ ...NEW_SCRIPT }); setProblems([]); setRunId(null); }}><Plus size={16} />New script</button>}
      </div>
      {st && (!st.enabled || !st.browserReady || !st.canRun) && (
        <div className="card border-amber-300 text-sm dark:border-amber-800" role="alert">
          {!st.enabled && <p>Running scripts is switched off on this server (<code>AUTOMATION_ENABLED</code>). You can still write and save scripts.</p>}
          {st.enabled && !st.browserReady && <p>The Chromium browser for Playwright is not installed on the server. In the project folder run <code>npx playwright install chromium</code>, then restart <code>npm run dev</code>.</p>}
          {st.enabled && !st.canRun && <p>Only Admins and Automation Engineers can run scripts. You can view and edit them.</p>}
        </div>
      )}
      <p className="text-xs text-slate-500">Scripts are Playwright tests in JavaScript. <code>page.goto('login.html')</code> opens the built-in Demo Shop. Runs happen in a separate process with a 2-minute limit, without access to TestPilot's secrets, and can only open approved sites.</p>

      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <aside className="card h-fit space-y-1">
          <h2 className="mb-1 text-sm font-semibold">Scripts</h2>
          <Async state={scripts} isEmpty={(d) => !d.length} empty="No scripts yet. Add the examples to start.">{(list) => (
            <ul className="space-y-1 text-sm">{list.map((s) => (
              <li key={s.id}><button className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 ${editing?.id === s.id ? 'bg-indigo-50 dark:bg-indigo-950' : ''}`} onClick={() => open(s)}>
                <span className="flex-1">{s.name}</span>{s.runs[0] && <Badge value={STATE_BADGE[s.runs[0].state]} />}
              </button></li>
            ))}</ul>
          )}</Async>
        </aside>

        <section className="min-w-0 space-y-4">
          {!editing && <div className="card text-sm text-slate-500">Pick a script, add the examples, or create a new one.</div>}
          {editing && (
            <div className="card space-y-3">
              <input className="input" aria-label="Script name" placeholder="Script name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} readOnly={readOnly} />
              <textarea className="input min-h-80 font-mono text-xs leading-5" spellCheck={false} aria-label="Script code" value={editing.code} readOnly={readOnly}
                onChange={(e) => setEditing({ ...editing, code: e.target.value })} onKeyDown={onTab} />
              {problems.length > 0 && <ul className="list-disc pl-5 text-sm text-red-600" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              {!readOnly && (
                <div className="flex flex-wrap gap-2">
                  <button className="btn" onClick={save}><Save size={16} />Save</button>
                  <button className="btn-primary" onClick={run} disabled={!st?.enabled || !st?.canRun}><Play size={16} />Save and run</button>
                  {editing.id && <button className="btn-danger ml-auto" onClick={remove}><Trash2 size={16} />Delete</button>}
                </div>
              )}
            </div>
          )}
          {runId && <RunView base={base} runId={runId} onDone={() => { scripts.reload(); history.reload(); }} />}
          <section className="card">
            <h2 className="mb-2 font-semibold">{editing?.id ? 'Runs of this script' : 'Recent runs'}</h2>
            <Async state={history} isEmpty={(d) => !d.length} empty="No runs yet.">{(runs) => (
              <ul className="space-y-1 text-sm">{runs.map((r) => (
                <li key={r.id}><button className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-1 py-1 text-left hover:bg-[var(--nav-hover)]" onClick={() => setRunId(r.id)}>
                  <Badge value={STATE_BADGE[r.state]} /><span>{r.scriptName}</span><span className="text-slate-500">{r.passed} passed, {r.failed} failed</span>
                  <span className="w-full text-xs text-slate-500 sm:ml-auto sm:w-auto sm:whitespace-nowrap">{r.durationMs ? `${(r.durationMs / 1000).toFixed(1)} s · ` : ''}{r.triggeredBy.name} · {new Date(r.createdAt).toLocaleString()}</span>
                </button></li>
              ))}</ul>
            )}</Async>
          </section>
        </section>
      </div>
      {aiOpen && <GenerateScript base={base} onClose={() => setAiOpen(false)} onUse={(code, name) => { setEditing({ name, code }); setProblems([]); setRunId(null); setAiOpen(false); }} />}
    </div>
  );
}

function RunView({ base, runId, onDone }) {
  const [run, setRun] = useState(null);
  const logRef = useRef(null);
  useEffect(() => {
    let stop = false;
    let timer;
    const poll = async () => {
      try {
        const r = await api(`${base}/runs/${runId}`);
        if (stop) return;
        setRun(r);
        if (['QUEUED', 'RUNNING'].includes(r.state)) timer = setTimeout(poll, 1500); else onDone();
      } catch { if (!stop) timer = setTimeout(poll, 3000); }
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [run?.logs]);
  if (!run) return <div className="card animate-pulse text-sm text-slate-500">Loading run…</div>;
  const active = ['QUEUED', 'RUNNING'].includes(run.state);
  const file = (a) => `/api${base}/runs/${run.id}/artifacts/${a.id}`;
  return (
    <section className="card space-y-3" data-testid="run-view">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Run: {run.scriptName}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${run.state === 'PASSED' ? 'bg-emerald-100 text-emerald-800' : active ? 'bg-sky-100 text-sky-800' : 'bg-red-600 text-white'}`} data-testid="run-state">{run.state}</span>
        <span className="text-sm text-slate-500">{run.passed} passed · {run.failed} failed{run.durationMs ? ` · ${(run.durationMs / 1000).toFixed(1)} s` : ''}</span>
      </div>
      {run.error && <p className="text-sm text-red-600">{run.error}</p>}
      {run.tests.length > 0 && (
        <ul className="space-y-2 text-sm">{run.tests.map((t, i) => (
          <li key={i} className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
            <p className="flex items-center gap-2"><Badge value={t.status === 'passed' ? 'PASSED' : t.status === 'skipped' ? 'SKIPPED' : 'FAILED'} /><span>{t.title}</span><span className="ml-auto text-xs text-slate-500">{(t.durationMs / 1000).toFixed(1)} s</span></p>
            {t.error && <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200">{t.error}</pre>}
          </li>
        ))}</ul>
      )}
      {run.artifacts?.some((a) => a.kind === 'screenshot') && (
        <div><h3 className="mb-1 text-sm font-semibold">Screenshots</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{run.artifacts.filter((a) => a.kind === 'screenshot').map((a) => (
            <a key={a.id} href={file(a)} target="_blank" rel="noreferrer" className="text-xs"><img src={file(a)} alt={a.name} className="h-28 w-full rounded border border-slate-200 object-cover object-top dark:border-slate-800" /><span className="line-clamp-2">{a.name}</span></a>
          ))}</div></div>
      )}
      {run.artifacts?.some((a) => a.kind !== 'screenshot') && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {run.artifacts.filter((a) => a.kind === 'report').map((a) => <a key={a.id} className="btn" href={`${file(a)}?download=1`} download>Download HTML report (.zip)</a>)}
          {run.artifacts.filter((a) => a.kind === 'trace').map((a) => <a key={a.id} className="btn" href={`${file(a)}?download=1`} download>Trace: {a.name.slice(0, 40)}</a>)}
          <span className="text-xs text-slate-500">Open traces at trace.playwright.dev. Unzip the report and open index.html.</span>
        </div>
      )}
      <details open={active}><summary className="cursor-pointer text-sm font-semibold">Log</summary>
        <pre ref={logRef} className="mt-1 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100" data-testid="run-log">{run.logs || (active ? 'Starting…' : '(empty)')}</pre></details>
    </section>
  );
}

function GenerateScript({ base, onClose, onUse }) {
  const { toast } = useUi();
  const [description, setDescription] = useState('Test that searching for "lamp" on the products page shows exactly one product, and that clearing the search shows all products again.');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const generate = async () => {
    setBusy(true);
    try { setResult(await api(`${base}/generate`, { method: 'POST', body: { description } })); } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Write a script with AI" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-500">Describe what to test. The AI knows the Demo Shop's pages and labels. Review the code before running it.</p>
        <textarea className="input" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} aria-label="What should the script test?" />
        <button className="btn-primary" onClick={generate} disabled={busy}><Sparkles size={16} />{busy ? 'Writing…' : 'Generate script'}</button>
        {result && (
          <>
            <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{result.code}</pre>
            {result.problems.length > 0 && <ul className="list-disc pl-5 text-red-600">{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <div className="flex justify-between"><span className="text-xs text-slate-500">{result.provider} · {result.model}</span>
              <button className="btn-primary" onClick={() => onUse(result.code, `AI: ${description.slice(0, 60)}`)}>Use this script</button></div>
          </>
        )}
      </div>
    </Modal>
  );
}
