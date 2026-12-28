import { useEffect, useRef, useState } from 'react';
import { Copy, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { copyToClipboard } from '../lib/exporters.js';
import { useUi, ModuleTitle } from '../components/ui.jsx';

const TABS = [['self', 'Self-assessment'], ['headers', 'Header checker'], ['sqli', 'SQL injection lab'], ['xss', 'XSS lab'], ['rate', 'Rate limits'], ['payloads', 'Payload library']];
const STATUS = {
  pass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300', fail: 'bg-red-600 text-white',
  warn: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300', info: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  skipped: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};
const Pill = ({ s }) => <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[s]}`}>{s === 'warn' ? 'Warning' : s[0].toUpperCase() + s.slice(1)}</span>;

function useRun() {
  const { toast } = useUi();
  const [state, setState] = useState({ busy: false, data: null });
  const run = async (fn) => {
    setState((s) => ({ ...s, busy: true }));
    try { setState({ busy: false, data: await fn() }); } catch (err) { toast(err.message, 'error'); setState((s) => ({ ...s, busy: false })); }
  };
  return [state, run];
}

export default function Security() {
  const [tab, setTab] = useState('self');
  return (
    <div className="space-y-4">
      <ModuleTitle>Security Testing Lab</ModuleTitle>
      <p className="text-sm text-slate-500">Attack demos run only against the built-in sandbox, which uses a throw-away database and an isolated page. Bursts of requests go only to the sandbox or to hosts an administrator approved. Never test systems you don't own.</p>
      <div className="flex flex-wrap gap-1" role="tablist">
        {TABS.map(([id, text]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'btn-primary' : 'btn'} onClick={() => setTab(id)}>{text}</button>)}
      </div>
      {tab === 'self' && <SelfCheck />}
      {tab === 'headers' && <Headers />}
      {tab === 'sqli' && <Sqli />}
      {tab === 'xss' && <Xss />}
      {tab === 'rate' && <RateLimit />}
      {tab === 'payloads' && <Payloads />}
    </div>
  );
}

function SelfCheck() {
  const [{ busy, data }, run] = useRun();
  return (
    <section className="card space-y-3">
      <p className="text-sm">TestPilot attacks its own API with common techniques — missing or forged login tokens, opening another project's data, cross-site requests, SQL injection, SSRF, weak passwords — and reports what it found, grouped by OWASP Top 10 category.</p>
      <button className="btn-primary" disabled={busy} onClick={() => run(() => api('/security/self-check', { method: 'POST' }))}><ShieldCheck size={16} />{busy ? 'Running probes…' : 'Run self-assessment'}</button>
      {data && (
        <>
          <p className="text-lg font-semibold" data-testid="self-score">{data.passed} of {data.total} checks passed</p>
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr>{['Check', 'OWASP category', 'Expected', 'Result', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{data.results.map((r) => (
              <tr key={r.id}><td className="td">{r.title}</td><td className="td text-xs">{r.owasp}</td><td className="td text-xs">{r.expected}</td>
                <td className="td text-xs">{r.actual}</td><td className="td"><Pill s={r.status} /></td></tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}

function Headers() {
  const [url, setUrl] = useState('https://example.com');
  const [{ busy, data }, run] = useRun();
  const color = { A: 'bg-emerald-600', B: 'bg-lime-600', C: 'bg-amber-500', D: 'bg-orange-600', F: 'bg-red-600' };
  return (
    <section className="card space-y-3">
      <p className="text-sm">Checks the HTTP security headers and cookie flags of any public website with one normal request (the same as opening it in a browser).</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api('/security/headers', { method: 'POST', body: { url } })); }}>
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Website URL" placeholder="https://example.com *" required />
        <button className="btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Check headers'}</button>
      </form>
      {data && (
        <>
          <div className="flex items-center gap-4">
            <span className={`flex h-16 w-16 items-center justify-center rounded-xl text-3xl font-bold text-white ${color[data.grade]}`} data-testid="grade">{data.grade}</span>
            <div><p className="font-semibold">Score {data.score}/100</p><p className="break-all text-xs text-slate-500">{data.url} · HTTP {data.status}</p></div>
          </div>
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr>{['Check', 'Result', 'Details', 'How to fix'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{data.checks.map((c) => (
              <tr key={c.id}><td className="td">{c.title}</td><td className="td"><Pill s={c.status} /></td><td className="td break-all text-xs">{c.detail}</td>
                <td className="td text-xs">{c.status !== 'pass' && <code>{c.fix}</code>}</td></tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}

function ModeSwitch({ mode, setMode, options }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Sandbox mode">
      {options.map(([id, text]) => <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'btn-primary' : 'btn'} onClick={() => setMode(id)}>{text}</button>)}
    </div>
  );
}

function Sqli() {
  const [mode, setMode] = useState('vulnerable');
  const [form, setForm] = useState({ username: "admin' --", password: 'anything' });
  const [q, setQ] = useState("' UNION SELECT username, password FROM users --");
  const [login, runLogin] = useRun();
  const [search, runSearch] = useRun();
  return (
    <div className="space-y-4">
      <section className="card space-y-2 text-sm">
        <p>The sandbox shop has a login form and a product search. In <b>Vulnerable</b> mode the code builds SQL by joining strings; in <b>Fixed</b> mode it uses a prepared statement with <code>?</code> placeholders, so input can never change the query. Each request runs on a fresh in-memory database.</p>
        <ModeSwitch mode={mode} setMode={setMode} options={[['vulnerable', 'Vulnerable code'], ['safe', 'Fixed code (parameters)']]} />
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">Login bypass</h2>
        <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); runLogin(() => api('/security/sandbox/sqli/login', { method: 'POST', body: { ...form, mode } })); }}>
          <input className="input font-mono" aria-label="Sandbox username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <input className="input font-mono" aria-label="Sandbox password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <button className="btn-primary" disabled={login.busy}>Log in</button>
        </form>
        {login.data && <SqlResult r={login.data} extra={login.data.loggedInAs ? <p className="font-semibold text-red-600" data-testid="sqli-login">Logged in as {login.data.loggedInAs}{mode === 'vulnerable' && form.password !== 'S3cr3t!Admin' ? ' — without knowing the password!' : ''}</p> : <p className="font-semibold text-emerald-700" data-testid="sqli-login">Login refused</p>} />}
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">Data leak through search (UNION)</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); runSearch(() => api('/security/sandbox/sqli/search', { method: 'POST', body: { q, mode } })); }}>
          <input className="input font-mono" aria-label="Sandbox product search" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn-primary" disabled={search.busy}>Search</button>
        </form>
        {search.data && <SqlResult r={search.data} />}
      </section>
    </div>
  );
}

function SqlResult({ r, extra }) {
  return (
    <div className="space-y-2 text-sm">
      {extra}
      <p className="text-xs text-slate-500">Query the database ran:</p>
      <pre className="overflow-x-auto rounded-lg bg-slate-100 p-2 text-xs dark:bg-slate-950">{r.query}{r.params ? `\nparameters: ${JSON.stringify(r.params)}` : ''}</pre>
      {r.error && <p className="text-red-600">{r.error} <span className="text-xs text-slate-500">(error messages like this also leak information)</span></p>}
      {r.rows.length > 0 && <table className="w-full" data-testid="sqli-rows"><thead><tr>{Object.keys(r.rows[0]).map((k) => <th key={k} className="th">{k}</th>)}</tr></thead>
        <tbody>{r.rows.map((row, i) => <tr key={i}>{Object.values(row).map((v, j) => <td key={j} className="td font-mono text-xs">{String(v)}</td>)}</tr>)}</tbody></table>}
      {!r.rows.length && !r.error && <p className="text-xs text-slate-500">No rows returned.</p>}
    </div>
  );
}

function Xss() {
  const [mode, setMode] = useState('vulnerable');
  const [payload, setPayload] = useState('<img src=x onerror="parent.postMessage(\'xss-executed\', \'*\')">');
  const [src, setSrc] = useState(null);
  const [fired, setFired] = useState(false);
  const frame = useRef(null);
  useEffect(() => {
    const listener = (e) => { if (e.source === frame.current?.contentWindow && e.data === 'xss-executed') setFired(true); };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);
  const load = (e) => { e.preventDefault(); setFired(false); setSrc(`/api/sandbox/xss?mode=${mode}&q=${encodeURIComponent(payload)}&t=${Date.now()}`); };
  return (
    <section className="card space-y-3 text-sm">
      <p>The sandbox shop's search page repeats what you searched for. If it does not escape your input, HTML and JavaScript in it will run (reflected XSS). The page is shown in an isolated frame with no access to TestPilot. The default payload only sends a signal back so you can see it ran.</p>
      <ModeSwitch mode={mode} setMode={setMode} options={[['vulnerable', 'Vulnerable (no escaping)'], ['escaped', 'Fixed: output escaped'], ['csp', 'Not escaped, but CSP blocks scripts']]} />
      <form className="flex gap-2" onSubmit={load}>
        <input className="input font-mono" aria-label="XSS payload" value={payload} onChange={(e) => setPayload(e.target.value)} />
        <button className="btn-primary">Search</button>
      </form>
      {src && (
        <>
          <p className={`font-semibold ${fired ? 'text-red-600' : 'text-emerald-700'}`} data-testid="xss-result" role="status">
            {fired ? 'Script executed: this page is vulnerable to XSS.' : 'No script ran (yet). Escaping or CSP stopped it.'}
          </p>
          <iframe ref={frame} title="Sandbox shop search page" src={src} sandbox="allow-scripts" className="h-40 w-full rounded-lg border border-slate-300 bg-white dark:border-slate-700" />
        </>
      )}
    </section>
  );
}

function RateLimit() {
  const [form, setForm] = useState({ target: 'sandbox', url: '', count: 10 });
  const [{ busy, data }, run] = useRun();
  return (
    <section className="card space-y-3 text-sm">
      <p>Sends a quick burst of requests and reports when the server starts answering <code>429 Too Many Requests</code>. The sandbox allows 5 requests per 10 seconds. Other hosts must be listed in <code>SECURITY_ALLOWED_TARGETS</code> by an administrator.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api('/security/rate-limit', { method: 'POST', body: { ...form, count: Number(form.count) } })); }}>
        <label className="flex flex-col gap-1">Target<select className="input !w-48" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} aria-label="Rate limit target">
          <option value="sandbox">Sandbox endpoint</option><option value="url">Approved URL</option></select></label>
        {form.target === 'url' && <label className="flex flex-col gap-1">URL<input className="input !w-80" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://staging.myapp.example/api/login" aria-label="Rate limit URL" /></label>}
        <label className="flex flex-col gap-1">Requests<input className="input !w-24" type="number" min={2} max={50} value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} aria-label="Request count" /></label>
        <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Run burst'}</button>
      </form>
      {data && (
        <>
          <p className="font-semibold" data-testid="rate-result">{data.limited ? `Rate limit kicked in at request ${data.firstLimitedAt}${data.retryAfter ? ` (Retry-After: ${data.retryAfter}s)` : ''}.` : 'No rate limiting detected for this burst.'}</p>
          <p className="text-xs text-slate-500">Status codes: {Object.entries(data.statuses).map(([k, v]) => `${k} × ${v}`).join(', ')}</p>
          <div className="flex flex-wrap gap-1">{data.results.map((r, i) => <span key={i} title={`${r.ms} ms`} className={`rounded px-1.5 py-0.5 font-mono text-xs ${r.status === 429 ? 'bg-red-600 text-white' : r.status < 400 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{i + 1}:{r.status}</span>)}</div>
        </>
      )}
    </section>
  );
}

const PAYLOADS = {
  'SQL injection': ["' OR '1'='1", "admin' --", "' UNION SELECT NULL, NULL --", "1; DROP TABLE users; --", "' AND SLEEP(5) --"],
  'Cross-site scripting (XSS)': ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><svg onload=alert(1)>', "javascript:alert(document.domain)", '<iframe src="javascript:alert(1)">'],
  'Path traversal': ['../../etc/passwd', '..\\..\\windows\\win.ini', '%2e%2e%2f%2e%2e%2fetc%2fpasswd', '....//....//etc/passwd'],
  'Input validation': ['', '   ', 'A'.repeat(300), '😀😀😀', 'null', '-1', '0', '99999999999999999999', '1.0e308', '\u0000'],
  'SSRF URLs (should be blocked)': ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://2130706433/', 'file:///etc/passwd'],
};

function Payloads() {
  const { toast } = useUi();
  return (
    <section className="card space-y-4 text-sm">
      <p>Standard test strings for checking that an application rejects or neutralises hostile input. Use them only on systems you are allowed to test, such as the sandbox or your own project's test environment.</p>
      {Object.entries(PAYLOADS).map(([group, items]) => (
        <div key={group}><h2 className="mb-1 font-semibold">{group}</h2>
          <ul className="space-y-1">{items.map((p) => (
            <li key={p} className="flex items-center gap-2">
              <code className="flex-1 truncate rounded bg-slate-100 px-2 py-1 text-xs dark:bg-slate-950" title={p}>{p === '' ? '(empty string)' : p.replace('\u0000', '\\u0000')}</code>
              <button className="btn !px-2 !py-1" aria-label={`Copy ${group} payload`} onClick={async () => { await copyToClipboard({ text: p }); toast('Copied'); }}><Copy size={12} /></button>
            </li>
          ))}</ul>
        </div>
      ))}
    </section>
  );
}
