import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, ChevronDown, Copy, Download, FileSpreadsheet, FileText, ListChecks } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api, label, store } from '../lib/api.js';
import {
  caseIds, casesToCsv, casesToHtml, casesToText, casesToXlsx, copyToClipboard, documentPart, download,
  markdownTablesToXlsx, markdownToText, slug, titleOf, toDocx,
} from '../lib/exporters.js';
import { Async, Badge, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const MODES = [
  {
    id: 'chat', label: 'Ask a QA question', placeholder: 'Ask anything about testing…',
    prompts: ['Which test cases failed and which bugs are linked to them?', 'Summarise the open bugs by severity and suggest what to fix first',
      'Explain boundary value analysis with an example', 'Write a bug report: checkout total doubles when I apply a coupon twice',
      'What should a regression suite for a login feature include?', 'Write a Playwright JavaScript test for a login page'],
  },
  {
    id: 'testcases', label: 'Generate test cases', placeholder: 'Describe the feature or paste the requirement…',
    prompts: ['Login page with email, password, "remember me" and a forgot-password link. Account locks after 5 failed attempts.',
      'Signup form: name, email, phone (India +91), password with strength rules, terms checkbox',
      'REST API POST /orders: creates an order from cart items, requires a bearer token, returns 201 with order id'],
  },
  {
    id: 'documents', label: 'Ask your documents', placeholder: 'Ask a question about the uploaded documents…',
    prompts: ['What are the password rules?', 'Summarise the payment requirements', 'Which features have acceptance criteria about timeouts?'],
  },
  {
    id: 'document', label: 'Write a test document', placeholder: 'Describe the application and what the document is for…',
    prompts: ['Test plan for a food delivery web app: browse restaurants, cart, UPI and card payment, order tracking',
      'Test strategy for a banking mobile app release', 'Test summary report template for a two-week sprint'],
  },
];

// Code blocks get their own copy button, like in ChatGPT or Claude.
function CodeBlock({ node, children }) {
  const { toast } = useUi();
  const [copied, setCopied] = useState(false);
  const code = (node?.children?.[0]?.children || []).map((c) => c.value || '').join('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { toast('Copy failed', 'error'); }
  };
  return (
    <div className="relative">
      <button type="button" onClick={copy} aria-label="Copy code" title="Copy code"
        className="absolute right-2 top-2 rounded-md border border-slate-300 bg-white p-1 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
      <pre>{children}</pre>
    </div>
  );
}
const MD_COMPONENTS = { pre: CodeBlock };

// HTML version of Markdown for rich copy: tables keep borders when pasted into Word, Excel or Google Docs.
const mdToHtml = (md) => renderToStaticMarkup(
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ table: ({ children }) => <table border="1" cellPadding="4" style={{ borderCollapse: 'collapse' }}>{children}</table> }}>{md}</ReactMarkdown>,
);

export default function AiAssistant() {
  const { project, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const location = useLocation();
  const navigate = useNavigate();
  const base = `/projects/${project.id}/ai`;
  // Opened from a requirement ("AI tests"): prefill the prompt and link the generated cases to it.
  const [requirement, setRequirement] = useState(location.state?.requirement || null);
  const status = useLoad('/ai/status');
  const sessions = useLoad(`${base}/sessions`);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [mode, setMode] = useState(location.state?.mode || 'testcases');
  const [input, setInput] = useState(location.state?.prefill || '');
  const [pending, setPending] = useState(null);
  const [useData, setUseData] = useState(store.get('ai-use-data') !== 'off');
  const [useDocs, setUseDocs] = useState(false);
  const [docIds, setDocIds] = useState(location.state?.documentIds || []);
  const docs = useLoad(`/projects/${project.id}/documents`);
  const readyDocs = docs.data?.documents.filter((d) => d.status === 'READY') || [];
  const bottom = useRef(null);
  const current = MODES.find((m) => m.id === mode);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, pending]);
  useEffect(() => { if (location.state) navigate('.', { replace: true, state: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (id) => {
    setActiveId(id); setMessages(null);
    try { setMessages((await api(`${base}/sessions/${id}`)).messages); }
    catch (err) { toast(err.message, 'error'); setMessages([]); }
  };
  const newChat = () => { setActiveId(null); setMessages([]); };
  const remove = async (s) => {
    if (!(await confirm(`Delete the conversation "${s.title}"?`))) return;
    try { await api(`${base}/sessions/${s.id}`, { method: 'DELETE' }); if (s.id === activeId) newChat(); sessions.reload(); }
    catch (err) { toast(err.message, 'error'); }
  };

  const send = async (e) => {
    e?.preventDefault();
    const content = input.trim();
    if (!content || pending) return;
    setPending({ content, mode });
    try {
      let id = activeId;
      if (!id) { id = (await api(`${base}/sessions`, { method: 'POST' })).id; setActiveId(id); }
      const { userMessage, assistantMessage } = await api(`${base}/sessions/${id}/messages`, { method: 'POST', body: { content, mode, useProjectData: useData, ...(requirement && mode === 'testcases' && { requirementId: requirement.id }), ...((mode === 'documents' || useDocs) && { useDocuments: useDocs, documentIds: docIds }) } });
      setMessages((list) => [...(list || []), userMessage, assistantMessage]);
      setInput('');
      setRequirement(null);
      sessions.reload();
    } catch (err) {
      toast(err.message, 'error'); // the typed text stays in the box so you can retry
    } finally {
      setPending(null);
    }
  };

  if (readOnly) {
    return <><ModuleTitle>AI QA Assistant</ModuleTitle>
      <div className="card text-sm">Viewers have read-only access. Ask an admin to change your role to use the assistant.</div></>;
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">AI QA Assistant</ModuleTitle>
        {status.data?.configured && <span className="text-xs text-slate-500" data-testid="ai-provider">{status.data.label} · {status.data.model}</span>}
      </div>
      {status.data && !status.data.configured && <SetupCard reason={status.data.reason} />}

      <div className="grid gap-4 lg:grid-cols-[15rem_1fr]">
        <aside className="card h-fit space-y-2">
          <button className="btn-primary w-full" onClick={newChat}>New chat</button>
          <Async state={sessions} isEmpty={(d) => !d.length} empty="No conversations yet.">{(list) => (
            <ul className="space-y-1 text-sm">{list.map((s) => (
              <li key={s.id} className={`flex items-center gap-1 rounded-lg ${s.id === activeId ? 'bg-indigo-50 dark:bg-indigo-950' : ''}`}>
                <button className="min-w-0 flex-1 truncate px-2 py-1.5 text-left hover:underline" onClick={() => open(s.id)} title={s.title}>{s.title}</button>
                <button className="px-2 text-slate-400 hover:text-red-600" aria-label={`Delete conversation ${s.title}`} onClick={() => remove(s)}>✕</button>
              </li>
            ))}</ul>
          )}</Async>
        </aside>

        <section className="flex min-w-0 flex-col gap-4">
          <div className="space-y-4" aria-live="polite">
            {messages === null && <div className="card animate-pulse text-sm text-slate-500">Loading conversation…</div>}
            {messages?.length === 0 && !pending && (
              <div className="card space-y-2 text-sm">
                <p className="font-semibold">What can I help you test in {project.name}?</p>
                <p className="text-slate-500">Pick a mode below. Generated test cases can be reviewed and saved straight into Test Cases. Every answer can be copied or downloaded as Word, Excel, text or Markdown.</p>
                <p className="text-slate-500">With <b>Use project data</b> ticked, you can ask about this project, for example "Which P0 test cases failed?", "Summarise open bugs by severity" or "Write a test summary report for this project".</p>
              </div>
            )}
            {messages?.map((m) => (m.role === 'user'
              ? <UserBubble key={m.id} message={m} />
              : <Answer key={m.id} message={m} base={base} project={project} onSaved={(saved) =>
                setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, meta: { ...x.meta, ...saved } } : x)))} />))}
            {pending && <>
              <UserBubble message={pending} />
              <div className="card animate-pulse text-sm text-slate-500" role="status">
                {pending.mode === 'chat' ? 'Thinking…' : pending.mode === 'testcases' ? 'Designing test cases… this can take 10–30 seconds.' : 'Writing the document… this can take up to a minute.'}
              </div>
            </>}
            <div ref={bottom} />
          </div>

          <form onSubmit={send} className="card sticky bottom-2 space-y-3">
            {requirement && mode === 'testcases' && (
              <p className="flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" role="status">
                Test cases you save from this answer will be linked to <b>{requirement.code}</b>.
                <button type="button" className="ml-auto underline" onClick={() => setRequirement(null)}>Don't link</button>
              </p>
            )}
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Assistant mode">
              {MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={mode === m.id}
                  className={mode === m.id ? 'btn-primary' : 'btn'} onClick={() => setMode(m.id)}>{m.label}</button>
              ))}
            </div>
            <textarea className="input" rows={3} aria-label="Message" placeholder={current.placeholder} value={input}
              onChange={(e) => setInput(e.target.value)} maxLength={8000}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {mode === 'documents' ? (
                <DocPicker docs={readyDocs} chosen={docIds} onChange={setDocIds} />
              ) : (
                <label className="flex items-center gap-2 text-xs" title="Adds the most relevant passages from uploaded documents as context">
                  <input type="checkbox" checked={useDocs} onChange={(e) => setUseDocs(e.target.checked)} disabled={!readyDocs.length} />
                  Use documents{readyDocs.length ? '' : ' (none uploaded)'}
                </label>
              )}
              {mode !== 'documents' && <label className="flex items-center gap-2 text-xs" title="Lets the assistant read this project's test cases, bugs, runs and activity for this message">
                <input type="checkbox" checked={useData} onChange={(e) => { setUseData(e.target.checked); store.set('ai-use-data', e.target.checked ? 'on' : 'off'); }} />
                Use project data
              </label>}
              <span className="text-xs text-slate-500">Enter to send · Shift+Enter for a new line</span>
              <button className="btn-primary ml-auto" disabled={!input.trim() || !!pending || !status.data?.configured}>{pending ? 'Working…' : 'Send'}</button>
            </div>
            {!messages?.length && <div className="flex flex-wrap gap-2">
              {current.prompts.map((p) => (
                <button key={p} type="button" className="rounded-full border border-slate-300 px-3 py-1 text-left text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  onClick={() => setInput(p)}>{p.length > 70 ? `${p.slice(0, 70)}…` : p}</button>
              ))}
            </div>}
          </form>
        </section>
      </div>
    </>
  );
}

function SetupCard({ reason }) {
  return (
    <div className="card space-y-2 border-amber-300 text-sm dark:border-amber-800" role="alert">
      <p className="font-semibold">The AI assistant is not set up yet</p>
      <p className="text-slate-500">{reason}.</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Get a free API key from <a className="text-indigo-600 underline" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Groq</a> or <a className="text-indigo-600 underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.</li>
        <li>Open <code>backend/.env</code> and set <code>AI_PROVIDER="groq"</code> and <code>GROQ_API_KEY="your key"</code> (or the Gemini equivalents).</li>
        <li>Restart <code>npm run dev</code> and reload this page.</li>
      </ol>
    </div>
  );
}

function UserBubble({ message }) {
  return (
    <div className="ml-auto max-w-[85%] rounded-xl bg-indigo-600 px-4 py-3 text-sm text-white">
      {message.mode !== 'chat' && <p className="mb-1 text-xs opacity-80">{MODES.find((m) => m.id === message.mode)?.label}</p>}
      <p className="whitespace-pre-wrap">{message.content}</p>
    </div>
  );
}

function Answer({ message, base, project, onSaved }) {
  const { meta = {} } = message;
  const cases = meta.testCases;
  const ids = cases ? caseIds(meta) : {};
  const tokens = (meta.usage?.input || 0) + (meta.usage?.output || 0);
  const isDocument = message.mode === 'document';
  const docTitle = titleOf(message.content, isDocument ? 'Test document' : 'TestPilot answer');
  const casesTitle = `${project.key} test cases`;
  const baseName = cases ? `${slug(project.key)}-test-cases-${new Date().toISOString().slice(0, 10)}` : slug(docTitle);
  const hasTable = /^\s*\|.+\|\s*$/m.test(message.content);

  const copies = [
    { key: 'all', label: 'Copy', title: 'Copy the whole response', icon: Copy,
      get: () => ({ text: cases ? `${message.content}\n\n${casesToText(cases, ids, casesTitle)}` : message.content,
        html: mdToHtml(message.content) + (cases ? casesToHtml(cases, ids) : '') }) },
    cases && { key: 'cases', label: 'Copy test cases', title: 'Copy only the test cases (pastes as a table into Excel, Word or Google Sheets)', icon: ListChecks,
      get: () => ({ text: casesToText(cases, ids, casesTitle), html: casesToHtml(cases, ids) }) },
    isDocument && { key: 'doc', label: 'Copy document', title: 'Copy only the document content', icon: FileText,
      get: () => { const md = documentPart(message.content); return { text: markdownToText(md), html: mdToHtml(md) }; } },
  ].filter(Boolean);

  const downloads = cases ? [
    { label: 'Excel (.xlsx)', icon: FileSpreadsheet, run: async () => download(await casesToXlsx(cases, ids,
      { title: casesTitle, project: `${project.key} — ${project.name}`, summary: '', assumptions: [] }), `${baseName}.xlsx`) },
    { label: 'Word (.docx)', icon: FileText, run: async () => download(await toDocx({ markdown: message.content, title: casesTitle,
      project: `${project.key} — ${project.name}`, cases, ids }), `${baseName}.docx`) },
    { label: 'CSV (TestPilot import format)', icon: FileSpreadsheet, run: async () => download(new Blob([casesToCsv(cases)], { type: 'text/csv' }), `${baseName}.csv`) },
    { label: 'Text (.txt)', icon: FileText, run: async () => download(new Blob([`${markdownToText(message.content)}\n${casesToText(cases, ids, casesTitle)}`], { type: 'text/plain' }), `${baseName}.txt`) },
  ] : [
    { label: 'Word (.docx)', icon: FileText, run: async () => download(await toDocx({ markdown: isDocument ? documentPart(message.content) : message.content,
      title: docTitle, project: `${project.key} — ${project.name}` }), `${baseName}.docx`) },
    hasTable && { label: 'Excel — tables (.xlsx)', icon: FileSpreadsheet, run: async () => download(await markdownTablesToXlsx(message.content), `${baseName}.xlsx`) },
    { label: 'Text (.txt)', icon: FileText, run: async () => download(new Blob([markdownToText(isDocument ? documentPart(message.content) : message.content)], { type: 'text/plain' }), `${baseName}.txt`) },
    { label: 'Markdown (.md)', icon: FileText, run: async () => download(new Blob([message.content], { type: 'text/markdown' }), `${baseName}.md`) },
  ].filter(Boolean);

  return (
    <article className="card space-y-3" data-testid="ai-answer">
      <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{message.content}</ReactMarkdown></div>
      {meta.sources?.length > 0 && <Sources sources={meta.sources} retrieval={meta.retrieval} />}
      {cases && <CaseReview cases={cases} savedCodes={meta.savedCodes} projectId={project.id}
        saveUrl={`${base}/sessions/${message.sessionId}/messages/${message.id}/save`} onSaved={onSaved} />}
      <div className="flex flex-wrap items-center gap-1 border-t border-slate-200 pt-2 text-xs text-slate-500 dark:border-slate-800">
        {copies.map((c) => <CopyButton key={c.key} {...c} />)}
        <DownloadMenu items={downloads} />
        <span className="ml-auto">{meta.provider && `${label(meta.provider)} · ${meta.model}`}{tokens > 0 && ` · ${tokens.toLocaleString()} tokens`}</span>
      </div>
    </article>
  );
}

const ICON_BUTTON = 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800';

function CopyButton({ label: text, title, icon: Icon, get }) {
  const { toast } = useUi();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await copyToClipboard(get()); setDone(true); setTimeout(() => setDone(false), 1500); }
    catch { toast('Copy failed. Your browser blocked clipboard access.', 'error'); }
  };
  return (
    <button type="button" className={ICON_BUTTON} onClick={copy} title={title} aria-label={title}>
      {done ? <Check size={14} /> : <Icon size={14} />}<span>{done ? 'Copied' : text}</span>
    </button>
  );
}

function DownloadMenu({ items }) {
  const { toast } = useUi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  const run = async (item) => {
    setOpen(false); setBusy(true);
    try { await item.run(); } catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
    finally { setBusy(false); }
  };
  return (
    <div className="relative" ref={ref}>
      <button type="button" className={ICON_BUTTON} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} disabled={busy} title="Download as a file" aria-label="Download as a file">
        <Download size={14} /><span>{busy ? 'Preparing…' : 'Download'}</span><ChevronDown size={12} />
      </button>
      {open && (
        <div role="menu" className="absolute bottom-full left-0 z-20 mb-1 w-64 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" onClick={() => run(item)}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
              <item.icon size={16} />{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CaseReview({ cases, savedCodes, saveUrl, projectId, onSaved }) {
  const { toast } = useUi();
  const suites = useLoad(`/projects/${projectId}`);
  const [chosen, setChosen] = useState(() => new Set(cases.map((_, i) => i)));
  const [suiteId, setSuiteId] = useState('');
  const [saving, setSaving] = useState(false);
  const toggle = (i) => setChosen((s) => { const next = new Set(s); next.has(i) ? next.delete(i) : next.add(i); return next; });
  const all = chosen.size === cases.length;

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api(saveUrl, { method: 'POST', body: { indexes: [...chosen].sort((a, b) => a - b), suiteId } });
      toast(`Saved ${saved.savedCodes.length} test cases to Test Cases`);
      onSaved(saved);
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full">
          <thead><tr>
            <th className="th w-8">{!savedCodes && <input type="checkbox" aria-label="Select all test cases" checked={all}
              onChange={() => setChosen(all ? new Set() : new Set(cases.map((_, i) => i)))} />}</th>
            {['Title', 'Type', 'Priority', 'Steps', 'Expected result'].map((h) => <th key={h} className="th">{h}</th>)}
          </tr></thead>
          <tbody>{cases.map((c, i) => (
            <tr key={i} className={!savedCodes && !chosen.has(i) ? 'opacity-50' : ''}>
              <td className="td">{!savedCodes && <input type="checkbox" aria-label={`Select ${c.title}`} checked={chosen.has(i)} onChange={() => toggle(i)} />}</td>
              <td className="td min-w-48">{c.title}{c.module && <span className="block text-xs text-slate-500">{c.module}</span>}
                {c.preconditions && <span className="block text-xs text-slate-500">Pre: {c.preconditions}</span>}</td>
              <td className="td">{label(c.type)}</td>
              <td className="td"><Badge value={c.priority} /></td>
              <td className="td min-w-56"><ol className="list-decimal pl-4 text-xs">{c.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
                {c.testData && <span className="mt-1 block text-xs text-slate-500">Data: {c.testData}</span>}</td>
              <td className="td min-w-48 text-xs">{c.expectedResult}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {savedCodes ? (
        <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">
          ✓ Saved as {savedCodes.length > 3 ? `${savedCodes[0]} … ${savedCodes.at(-1)}` : savedCodes.join(', ')}. <Link className="underline" to="/test-cases">Open Test Cases</Link>
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select className="input !w-auto" aria-label="Save into suite" value={suiteId} onChange={(e) => setSuiteId(e.target.value)}>
            <option value="">No suite</option>
            {suites.data?.suites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className="btn-primary" disabled={!chosen.size || saving} onClick={save}>
            {saving ? 'Saving…' : `Save ${chosen.size} selected to Test Cases`}
          </button>
        </div>
      )}
    </div>
  );
}

function DocPicker({ docs, chosen, onChange }) {
  const [open, setOpen] = useState(false);
  if (!docs.length) return <span className="text-xs text-amber-700">No documents yet: upload some on the Documents page.</span>;
  const label = chosen.length ? `${chosen.length} of ${docs.length} documents` : docs.length === 1 ? "the 1 document" : `all ${docs.length} documents`;
  return (
    <div className="relative text-xs">
      <button type="button" className="btn !px-2 !py-1 text-xs" onClick={() => setOpen(!open)} aria-expanded={open}>Search in: {label}</button>
      {open && (
        <div className="absolute bottom-full left-0 z-20 mb-1 max-h-64 w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <button type="button" className="mb-1 underline" onClick={() => onChange([])}>All documents</button>
          {docs.map((d) => (
            <label key={d.id} className="flex items-center gap-2 py-1">
              <input type="checkbox" checked={chosen.includes(d.id)} onChange={(e) => onChange(e.target.checked ? [...chosen, d.id] : chosen.filter((x) => x !== d.id))} />{d.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Sources({ sources, retrieval }) {
  return (
    <details className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800" open>
      <summary className="cursor-pointer font-semibold">Sources ({sources.length}) · {retrieval === 'hybrid' ? 'hybrid search' : 'keyword search'}</summary>
      <ol className="mt-2 space-y-2" data-testid="sources">{sources.map((s) => (
        <li key={s.n}><b>[{s.n}] {s.documentName}</b>{s.page ? `, page ${s.page}` : ''}{s.heading ? `, ${s.heading}` : ''}
          <p className="mt-0.5 whitespace-pre-wrap text-slate-500">{s.excerpt}{s.excerpt.length >= 400 ? '…' : ''}</p></li>
      ))}</ol>
    </details>
  );
}
