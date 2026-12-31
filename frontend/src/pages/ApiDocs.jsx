import { useEffect, useMemo, useState } from 'react';
import { Download, Play } from 'lucide-react';
import { useApp } from '../App.jsx';
import { Async, ModuleTitle } from '../components/ui.jsx';

const METHOD_COLOR = { get: 'tone-info', post: 'tone-pass', put: 'tone-warn', patch: 'tone-skip', delete: 'tone-fail' };

export default function ApiDocs() {
  // The spec is plain OpenAPI JSON (not wrapped in { success, data }), so it is fetched directly.
  const [spec, setSpec] = useState({ data: null, error: null });
  const load = () => fetch('/api/docs/openapi.json').then((r) => r.json()).then((data) => setSpec({ data, error: null }))
    .catch(() => setSpec({ data: null, error: 'Could not load the API description. Please try again in a minute.' }));
  useEffect(() => { load(); }, []);
  const [filter, setFilter] = useState('');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">API Docs</ModuleTitle>
        <a className="btn" href="/api/docs/openapi.json" download="testpilot-openapi.json"><Download size={16} />OpenAPI JSON (import into Postman)</a>
      </div>
      <p className="text-sm text-2">Every endpoint of TestPilot's REST API. "Try it" calls the API as you, using your current login. Responses look like <code>{'{ success, message, data }'}</code>; write requests need the header <code>X-Requested-With: testpilot</code>.</p>
      <input className="input" placeholder="Filter by path, tag or description" aria-label="Filter endpoints" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <Async state={{ ...spec, reload: load }}>{(s) => <Groups spec={s} filter={filter.toLowerCase()} />}</Async>
    </div>
  );
}

function Groups({ spec, filter }) {
  const groups = useMemo(() => {
    const out = {};
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        if (filter && !`${method} ${path} ${op.summary} ${op.tags[0]}`.toLowerCase().includes(filter)) continue;
        (out[op.tags[0]] ||= []).push({ method, path, op });
      }
    }
    return out;
  }, [spec, filter]);
  return Object.entries(groups).map(([tag, ops]) => (
    <section key={tag} className="card space-y-1">
      <h2 className="mb-1 font-semibold">{tag} <span className="text-xs font-normal text-2">({ops.length})</span></h2>
      {ops.map((o) => <Endpoint key={`${o.method} ${o.path}`} {...o} />)}
    </section>
  ));
}

function Endpoint({ method, path, op }) {
  const { project } = useApp();
  const [open, setOpen] = useState(false);
  const fill = (p) => p.replace('{projectId}', project?.id || '{projectId}');
  const [url, setUrl] = useState(fill(path));
  const example = op.requestBody?.content['application/json']?.example;
  const [body, setBody] = useState(example ? JSON.stringify(example, null, 2) : '');
  const [result, setResult] = useState(null);
  const send = async () => {
    const started = performance.now();
    try {
      const res = await fetch(`/api${url}`, {
        method: method.toUpperCase(),
        headers: { 'X-Requested-With': 'testpilot', ...(body && method !== 'get' && { 'Content-Type': 'application/json' }) },
        body: method === 'get' || !body ? undefined : body,
      });
      const text = await res.text();
      let pretty = text;
      try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON */ }
      setResult({ status: res.status, ms: Math.round(performance.now() - started), body: pretty.slice(0, 20_000) });
    } catch (err) { setResult({ status: 0, ms: 0, body: err.message }); }
  };
  return (
    <div className="rounded-lg border border-theme">
      <button className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 text-left text-sm" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`tag w-16 justify-center !rounded-md font-mono uppercase ${METHOD_COLOR[method]}`}>{method}</span>
        <code className="min-w-0 break-all text-xs">{path}</code><span className="w-full text-xs text-2 sm:ml-auto sm:w-auto">{op.summary}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-theme p-2 text-sm">
          <div className="flex gap-2"><input className="input font-mono text-xs" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Request path" />
            <button className="btn-primary" onClick={send}><Play size={14} />Try it</button></div>
          {method !== 'get' && <textarea className="input font-mono text-xs" rows={Math.min(10, (body.match(/\n/g) || []).length + 2)} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Request body" placeholder="(no body)" />}
          {result && (
            <div data-testid="try-result">
              <p className={`text-xs font-semibold ${result.status >= 200 && result.status < 300 ? 'text-pass' : 'text-fail'}`}>HTTP {result.status} · {result.ms} ms</p>
              <pre className="max-h-72 code-block">{result.body}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
