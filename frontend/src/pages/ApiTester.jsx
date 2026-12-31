import { useState } from 'react';
import { CasePicker } from '../components/ImportResults.jsx';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../App.jsx';
import { api, label } from '../lib/api.js';
import { Play, Settings2 } from 'lucide-react';
import { Async, Badge, Field, Modal, formData, useLoad, useUi, ModuleTitle, PasswordInput } from '../components/ui.jsx';
import { store } from '../lib/api.js';

const EMPTY = { method: 'GET', url: '', query: [], headers: [], body: '', assertions: [], extract: [] };
const TABS = ['query', 'headers', 'auth', 'body', 'assertions', 'extract'];

export default function ApiTester() {
  const { project, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}/api-tests`;
  const [req, setReq] = useState(EMPTY);
  const [auth, setAuth] = useState({ type: 'none' });
  const [tab, setTab] = useState('query');
  const [response, setResponse] = useState(null);
  const [sending, setSending] = useState(false);
  const [loaded, setLoaded] = useState(null); // the saved request that is open, so it can be updated
  const [sent, setSent] = useState(null); // the request that produced the response on screen
  const navigate = useNavigate();
  const saved = useLoad(`${base}/saved`);
  const history = useLoad(`${base}/history`);
  const environments = useLoad(`${base}/environments`);
  const runs = useLoad(`${base}/runs`);
  const [envId, setEnvId] = useState(store.get(`api-env-${project.id}`) || '');
  const [managing, setManaging] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [running, setRunning] = useState(null);
  const [stopOnFailure, setStopOnFailure] = useState(false);
  const [testCase, setTestCase] = useState(null); // the test case this request checks
  const [testRunId, setTestRunId] = useState('');
  const openRuns = useLoad(`/projects/${project.id}/runs?state=OPEN`);
  const activeEnv = environments.data?.find((e) => e.id === envId);
  const chooseEnv = (id) => { setEnvId(id); store.set(`api-env-${project.id}`, id); };
  const runCollection = async (collection) => {
    setRunning(collection);
    try { setRunResult(await api(`${base}/run-collection`, { method: 'POST', body: { collection, stopOnFailure, ...(testRunId && { testRunId }), ...(activeEnv && { environmentId: activeEnv.id }) } })); runs.reload(); history.reload(); }
    catch (err) { toast(err.message, 'error'); }
    finally { setRunning(null); }
  };
  const set = (patch) => setReq((r) => ({ ...r, ...patch }));
  const setRow = (field, i, patch) => set({ [field]: req[field].map((row, n) => (n === i ? { ...row, ...patch } : row)) });
  const dropRow = (field, i) => set({ [field]: req[field].filter((_, n) => n !== i) });

  const send = async (e) => {
    e.preventDefault(); setSending(true); setResponse(null); setSent(req);
    try { setResponse(await api(`${base}/send`, { method: 'POST', body: { ...req, auth, ...(activeEnv && { environmentId: activeEnv.id }) } })); history.reload(); }
    catch (err) { toast(err.message, 'error'); }
    finally { setSending(false); }
  };
  const save = async (e) => {
    const extra = formData(e); const form = e.currentTarget;
    try { setLoaded(await api(`${base}/saved`, { method: 'POST', body: { ...req, ...extra, testCaseId: testCase?.id } })); form.reset(); saved.reload(); toast('Saved. Credentials are never stored.'); }
    catch (err) { toast(err.message, 'error'); }
  };
  const update = async () => {
    try { setLoaded(await api(`${base}/saved/${loaded.id}`, { method: 'PUT', body: { ...req, name: loaded.name, collection: loaded.collection, testCaseId: testCase?.id } })); saved.reload(); toast(`"${loaded.name}" updated. Credentials are never stored.`); }
    catch (err) { toast(err.message, 'error'); }
  };
  const failedChecks = response?.checks.filter((c) => !c.passed) || [];
  const reportBug = () => {
    let path = response.requestUrl;
    try { path = new URL(response.requestUrl).pathname; } catch { /* keep it as typed */ }
    navigate('/bugs', { state: { draft: {
      title: `API check failed: ${sent.method} ${path}`.slice(0, 200), module: 'API', environment: activeEnv?.name || project.environment,
      steps: `1. Send ${sent.method} ${response.requestUrl}${sent.body ? '\n2. Use the request body saved in API Testing' : ''}`,
      expectedResult: sent.assertions.map((a) => ({ status: `Status is ${a.expected}`, time: `Answer within ${a.expected} ms`, contains: `Body contains "${a.expected}"`, json: `${a.path} equals ${a.expected}`, schema: 'Body matches the JSON Schema' }[a.type])).join('\n') || 'The request succeeds',
      actualResult: [response.error || `Status ${response.status} in ${response.durationMs} ms`, ...failedChecks.map((c) => `Failed: ${c.label}${c.detail ? ` (${c.detail})` : ''}`)].join('\n').slice(0, 5000),
    } } });
  };
  const remove = async (item) => {
    if (!(await confirm(`Delete "${item.name}"?`))) return;
    try { await api(`${base}/saved/${item.id}`, { method: 'DELETE' }); if (loaded?.id === item.id) setLoaded(null); saved.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const pretty = (body) => { try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; } };

  if (readOnly) return <><ModuleTitle>API Testing</ModuleTitle><History state={history} /></>;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">API Testing</ModuleTitle>
        <label className="flex items-center gap-2 text-sm">Environment
          <select className="input !w-48" aria-label="Environment" value={activeEnv ? envId : ''} onChange={(e) => chooseEnv(e.target.value)}>
            <option value="">No environment</option>
            {environments.data?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <button className="btn" onClick={() => setManaging(true)}><Settings2 size={16} />Environments</button>
      </div>
      {activeEnv && <p className="text-xs text-2">Use <code>{'{{name}}'}</code> anywhere in the URL, params, headers, auth or body. Variables in {activeEnv.name}: {activeEnv.variables.map((v) => v.key).join(', ') || 'none yet'}.</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0 space-y-4">
          <form onSubmit={send} className="card space-y-3">
            <div className="flex flex-wrap gap-2">
              <select className="input !w-28" aria-label="Method" value={req.method} onChange={(e) => set({ method: e.target.value })}>
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => <option key={m}>{m}</option>)}
              </select>
              <input className="input !w-auto flex-1" aria-label="Request URL" placeholder="https://api.github.com/repos/microsoft/playwright *" required value={req.url} onChange={(e) => set({ url: e.target.value })} />
              <button className="btn-primary" disabled={sending}>{sending ? 'Sending…' : 'Send'}</button>
            </div>
            <div className="seg-group" role="tablist">
              {TABS.map((t) => <button type="button" role="tab" aria-selected={tab === t} key={t} className={tab === t ? 'seg-on' : 'seg'} onClick={() => setTab(t)}>{label(t)}{req[t]?.length > 0 && Array.isArray(req[t]) ? ` (${req[t].length})` : ''}</button>)}
            </div>
            {(tab === 'query' || tab === 'headers') && <>
              {req[tab].map((row, i) => (
                <div key={i} className="flex gap-2">
                  <input className="input" aria-label="Key" placeholder="Key" value={row.key} onChange={(e) => setRow(tab, i, { key: e.target.value })} />
                  <input className="input" aria-label="Value" placeholder="Value" value={row.value} onChange={(e) => setRow(tab, i, { value: e.target.value })} />
                  <button type="button" className="btn" aria-label="Remove row" onClick={() => dropRow(tab, i)}>✕</button>
                </div>
              ))}
              <button type="button" className="btn" onClick={() => set({ [tab]: [...req[tab], { key: '', value: '' }] })}>Add row</button>
            </>}
            {tab === 'auth' && <div className="grid gap-2 sm:grid-cols-3">
              <Field name="authType" label="Type" options={['none', 'bearer', 'basic']} value={auth.type} onChange={(e) => setAuth({ type: e.target.value })} />
              {auth.type === 'bearer' && <Field name="token" label="Token" type="password" value={auth.token || ''} onChange={(e) => setAuth({ ...auth, token: e.target.value })} />}
              {auth.type === 'basic' && <>
                <Field name="username" label="Username" value={auth.username || ''} onChange={(e) => setAuth({ ...auth, username: e.target.value })} />
                <Field name="password" label="Password" type="password" value={auth.password || ''} onChange={(e) => setAuth({ ...auth, password: e.target.value })} />
              </>}
            </div>}
            {tab === 'body' && <textarea className="input font-mono" rows={8} aria-label="Request body" placeholder='{"name": "test"}' value={req.body} onChange={(e) => set({ body: e.target.value })} />}
            {tab === 'extract' && <>
              <p className="text-xs text-2">Save values from this response as variables for the next requests in a collection run, for example a login token: variable <code>authToken</code>, path <code>data.token</code>, then use <code>{'{{authToken}}'}</code> later.</p>
              {req.extract.map((x, i) => (
                <div key={i} className="flex gap-2">
                  <input className="input" aria-label="Variable name" placeholder="authToken" value={x.variable} onChange={(e) => setRow('extract', i, { variable: e.target.value })} />
                  <input className="input" aria-label="JSON path" placeholder="data.token" value={x.path} onChange={(e) => setRow('extract', i, { path: e.target.value })} />
                  <button type="button" className="btn" aria-label="Remove extract rule" onClick={() => dropRow('extract', i)}>✕</button>
                </div>
              ))}
              <button type="button" className="btn" onClick={() => set({ extract: [...req.extract, { variable: '', path: '' }] })}>Add variable</button>
            </>}
            {tab === 'assertions' && <>
              {req.assertions.map((a, i) => (
                <div key={i} className="flex flex-wrap gap-2">
                  <select className="input !w-44" aria-label="Assertion type" value={a.type} onChange={(e) => setRow('assertions', i, { type: e.target.value })}>
                    <option value="status">Status equals</option><option value="time">Time below (ms)</option><option value="contains">Body contains</option><option value="json">JSON value equals</option><option value="schema">JSON Schema</option>
                  </select>
                  {a.type === 'json' && <input className="input !w-44" aria-label="JSON path" placeholder="data.items[0].id" value={a.path || ''} onChange={(e) => setRow('assertions', i, { path: e.target.value })} />}
                  <input className="input !w-auto flex-1" aria-label="Expected value" placeholder={a.type === 'schema' ? '{"type":"object"}' : 'Expected'} value={a.expected} onChange={(e) => setRow('assertions', i, { expected: e.target.value })} />
                  <button type="button" className="btn" aria-label="Remove assertion" onClick={() => dropRow('assertions', i)}>✕</button>
                </div>
              ))}
              <button type="button" className="btn" onClick={() => set({ assertions: [...req.assertions, { type: 'status', expected: '200' }] })}>Add assertion</button>
            </>}
          </form>

          {response && (
            <section className="card space-y-2 text-sm" data-testid="response">
              <div className="flex flex-wrap items-center gap-3">
                <Badge value={response.passed ? 'PASSED' : 'FAILED'} />
                {response.status && <b>Status {response.status}</b>}<span>{response.durationMs} ms</span>
                {response.truncated && <span className="text-warn">Body truncated at 1 MB</span>}
                {!response.passed && <button className="btn-danger btn-sm ml-auto" onClick={reportBug}>Report bug</button>}
              </div>
              {response.error && <p role="alert" className="text-fail">{response.error}</p>}
              {response.unresolved?.length > 0 && <p className="text-warn">Unknown variables left as typed: {response.unresolved.map((v) => `{{${v}}}`).join(', ')}{activeEnv ? '' : ' (no environment selected)'}.</p>}
              {Object.keys(response.extracted || {}).length > 0 && <p className="text-2">Extracted: {Object.keys(response.extracted).join(', ')} (used by the next requests in a collection run)</p>}
              <p className="break-all text-2">{req.method} {response.requestUrl}</p>
              {response.checks.map((c, i) => <p key={i} className={c.passed ? 'text-pass' : 'text-fail'}>{c.passed ? '✓' : '✗'} {c.label} {c.detail && `— ${c.detail}`}</p>)}
              {response.headers && <details><summary className="cursor-pointer font-medium">Response headers</summary>
                <pre className="overflow-auto text-xs">{Object.entries(response.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre></details>}
              {response.body !== undefined && <pre className="max-h-96 code-block">{pretty(response.body) || '(empty body)'}</pre>}
            </section>
          )}
          <History state={history} />
          <section className="card">
            <h2 className="mb-2 font-semibold">Collection runs</h2>
            <Async state={runs} isEmpty={(d) => !d.length} empty="No collection runs yet. Save requests into a collection and press Run.">{(items) => (
              <ul className="space-y-1 text-sm">{items.map((r) => (
                <li key={r.id}><button className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-1 py-1 text-left hover:bg-[var(--nav-hover)]" onClick={() => setRunResult(r)}>
                  <Badge value={r.passed === r.total ? 'PASSED' : 'FAILED'} /><b>{r.collection}</b><span>{r.passed}/{r.total} passed</span>
                  <span className="w-full text-xs text-2 sm:ml-auto sm:w-auto sm:whitespace-nowrap">{r.environment || 'no environment'} · {r.durationMs} ms · {new Date(r.createdAt).toLocaleString()}</span></button></li>
              ))}</ul>
            )}</Async>
          </section>
        </div>

        <aside className="card h-fit space-y-3">
          <h2 className="font-semibold">Collections</h2>
          <Async state={saved} isEmpty={(d) => !d.length} empty="Nothing saved yet.">{(items) => (
            <div className="space-y-3">
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={stopOnFailure} onChange={(e) => setStopOnFailure(e.target.checked)} />Stop a run at the first failure</label>
            {openRuns.data?.length > 0 && items.some((i) => i.testCase) && <label className="block text-xs">Put results into a test run<select className="input mt-1" value={testRunId} onChange={(e) => setTestRunId(e.target.value)}><option value="">No, only the test case history</option>{openRuns.data.map((r) => <option key={r.id} value={r.id}>{r.code} {r.name}</option>)}</select></label>}
            {[...new Set(items.map((i) => i.collection))].map((collection) => (
            <div key={collection}>
            <div className="mb-1 flex items-center justify-between"><span className="text-xs font-semibold uppercase text-2">{collection}</span>
              <button className="btn btn-sm !px-2" disabled={!!running} onClick={() => runCollection(collection)} aria-label={`Run collection ${collection}`}><Play size={12} />{running === collection ? 'Running…' : 'Run'}</button></div>
            <ul className="space-y-1 text-sm">{items.filter((i) => i.collection === collection).map((item) => (
              <li key={item.id} className="flex items-center gap-1">
                <button className="flex-1 truncate text-left hover:underline" onClick={() => { setReq({ method: item.method, url: item.url, query: item.query, headers: item.headers, body: item.body, assertions: item.assertions, extract: item.extract || [] }); setLoaded(item); setTestCase(item.testCase && { id: item.testCaseId, ...item.testCase }); setResponse(null); }} aria-current={loaded?.id === item.id || undefined}>
                  <span className="text-xs text-2">{item.method}</span>{item.testCase && <span className="text-xs text-2"> · {item.testCase.code}</span>}<br />{item.name}</button>
                <button className="btn-ghost btn-sm !px-2 hover:text-[color:var(--danger)]" aria-label={`Delete ${item.name}`} onClick={() => remove(item)}>✕</button>
              </li>
            ))}</ul>
            </div>
            ))}
            </div>
          )}</Async>
          <div className="space-y-1 border-t border-theme pt-3 text-sm"><span className="label-text">Counts for test case</span><CasePicker value={testCase} onChange={setTestCase} label="Counts for test case" /><p className="text-xs text-2">Optional. Save the request to keep it. Running its collection then passes or fails this test case.</p></div>
          {loaded && <div className="space-y-2 border-t border-theme pt-3 text-sm">
            <p>Open: <b>{loaded.name}</b></p>
            <div className="flex gap-2"><button className="btn-soft flex-1" disabled={!req.url} onClick={update}>Update “{loaded.name.length > 16 ? `${loaded.name.slice(0, 15)}…` : loaded.name}”</button>
              <button className="btn" onClick={() => { setLoaded(null); setReq(EMPTY); setTestCase(null); setResponse(null); }}>New</button></div>
          </div>}
          <form onSubmit={save} className="space-y-2 border-t border-theme pt-3">
            <input className="input" name="name" aria-label="Request name" placeholder="Request name *" required />
            <input className="input" name="collection" aria-label="Collection" placeholder="Collection (General)" />
            <button className="btn w-full" disabled={!req.url}>{loaded ? 'Save as a new request' : 'Save current request'}</button>
          </form>
        </aside>
      </div>
      {managing && <Environments base={base} list={environments} onClose={() => setManaging(false)} />}
      {runResult && (
        <Modal title={`Run: ${runResult.collection} — ${runResult.passed}/${runResult.total} passed`} onClose={() => setRunResult(null)}>
          <p className="mb-2 text-sm text-2">{runResult.environment ? `Environment ${runResult.environment}` : 'No environment'} · {runResult.durationMs} ms · {new Date(runResult.createdAt).toLocaleString()}</p>
          {runResult.testCases?.length > 0 && <p className="mb-2 text-sm" role="status">Test cases updated: {runResult.testCases.map((t) => `${t.code} ${label(t.status).toLowerCase()}`).join(', ')}{runResult.testRun && ` in ${runResult.testRun.code}`}.</p>}
          <div className="max-h-[60vh] space-y-2 overflow-y-auto" data-testid="run-results">
            {runResult.results.map((r, i) => (
              <div key={i} className="tile text-sm">
                <p className="flex flex-wrap items-center gap-2"><Badge value={r.passed ? 'PASSED' : 'FAILED'} /><b>{i + 1}. {r.name}</b>
                  <span className="text-2">{r.method} {r.status ?? 'error'} · {r.durationMs} ms</span></p>
                <p className="break-all text-xs text-2">{r.url}</p>
                {r.error && <p className="text-fail">{r.error}</p>}
                {r.checks.map((c, n) => <p key={n} className={c.passed ? 'text-pass' : 'text-fail'}>{c.passed ? '✓' : '✗'} {c.label} {c.detail && `— ${c.detail}`}</p>)}
                {r.extracted?.length > 0 && <p className="text-xs text-2">Saved variables: {r.extracted.join(', ')}</p>}
                {r.unresolved?.length > 0 && <p className="text-xs text-warn">Unknown variables: {r.unresolved.join(', ')}</p>}
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

function Environments({ base, list, onClose }) {
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState(list.data?.[0] ? structuredClone(list.data[0]) : { name: 'QA', variables: [{ key: 'baseUrl', value: '', secret: false }] });
  const setVar = (i, patch) => setEditing((e) => ({ ...e, variables: e.variables.map((v, n) => (n === i ? { ...v, ...patch } : v)) }));
  const save = async () => {
    try {
      const body = { name: editing.name, variables: editing.variables.filter((v) => v.key).map(({ key, value, secret }) => ({ key, value, secret })) };
      const saved = await api(editing.id ? `${base}/environments/${editing.id}` : `${base}/environments`, { method: editing.id ? 'PUT' : 'POST', body });
      toast('Environment saved'); await list.reload(); setEditing(structuredClone(saved));
    } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async () => {
    if (!editing.id || !(await confirm(`Delete environment "${editing.name}"?`))) return;
    try { await api(`${base}/environments/${editing.id}`, { method: 'DELETE' }); await list.reload(); onClose(); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <Modal title="Environments" onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-1">
        {list.data?.map((e) => <button key={e.id} className={editing.id === e.id ? 'seg-on' : 'seg'} onClick={() => setEditing(structuredClone(e))}>{e.name}</button>)}
        <button className="btn" onClick={() => setEditing({ name: '', variables: [{ key: 'baseUrl', value: '', secret: false }] })}>+ New</button>
      </div>
      <div className="space-y-2 text-sm">
        <Field name="envName" label="Environment name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="QA, Staging…" />
        <p className="text-xs text-2">Mark tokens and passwords as <b>Secret</b>: they are encrypted on the server and never shown again. Leave a secret empty to keep its saved value.</p>
        {editing.variables.map((v, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className="input" aria-label="Variable name" placeholder="name" value={v.key} onChange={(e) => setVar(i, { key: e.target.value })} />
            {v.secret
              ? <span className="w-full"><PasswordInput aria-label="Variable value" placeholder={v.hasValue ? '•••••• (saved)' : 'value'} value={v.value} onChange={(e) => setVar(i, { value: e.target.value })} /></span>
              : <input className="input" aria-label="Variable value" placeholder="value" value={v.value} onChange={(e) => setVar(i, { value: e.target.value })} />}
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={v.secret} onChange={(e) => setVar(i, { secret: e.target.checked })} />Secret</label>
            <button className="btn" aria-label="Remove variable" onClick={() => setEditing({ ...editing, variables: editing.variables.filter((_, n) => n !== i) })}>✕</button>
          </div>
        ))}
        <button className="btn" onClick={() => setEditing({ ...editing, variables: [...editing.variables, { key: '', value: '', secret: false }] })}>Add variable</button>
        <div className="flex justify-between pt-2">
          {editing.id ? <button className="btn-danger" onClick={remove}>Delete environment</button> : <span />}
          <button className="btn-primary" onClick={save}>Save environment</button>
        </div>
      </div>
    </Modal>
  );
}

function History({ state }) {
  return (
    <section className="card">
      <h2 className="mb-2 font-semibold">History (last 30)</h2>
      <Async state={state} isEmpty={(d) => !d.length} empty="No requests sent yet.">{(items) => (
        <ul className="space-y-1 text-sm">{items.map((h) => (
          <li key={h.id} className="flex min-w-0 items-center gap-2"><Badge value={h.passed ? 'PASSED' : 'FAILED'} /><b>{h.method}</b>
            <span className="min-w-0 truncate">{h.url}</span><span className="ml-auto shrink-0 whitespace-nowrap text-xs text-2">{h.statusCode || 'error'} · {h.durationMs} ms</span></li>
        ))}</ul>
      )}</Async>
    </section>
  );
}
