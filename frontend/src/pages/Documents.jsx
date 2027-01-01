import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOpenOnArrival } from '../lib/arrival.js';
import { Download, FileText, ListChecks, MessageSquareText, Search, Trash2, Upload } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api, upload, dateOnly } from '../lib/api.js';
import { Async, Badge, Modal, RowMenu, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const size = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export default function Documents() {
  const { project, readOnly, user } = useApp();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const base = `/projects/${project.id}/documents`;
  const docs = useLoad(base);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState(null);
  useOpenOnArrival('view', setViewing); // from a requirement that was taken from the document
  const [extracting, setExtracting] = useState(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);

  const send = async (files) => {
    setBusy(true);
    for (const file of files) {
      try {
        const doc = await upload(base, file);
        toast(doc.status === 'READY' ? `${doc.name} is ready to search` : `${doc.name}: ${doc.error}`, doc.status === 'READY' ? 'success' : 'error');
      } catch (err) { toast(err.message, 'error'); }
    }
    setBusy(false); docs.reload();
  };
  const search = async (e) => {
    e.preventDefault();
    try { setFound(await api(`${base}/search?q=${encodeURIComponent(query)}`)); } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async (d) => {
    if (!(await confirm(`Delete "${d.name}" and its search index?`))) return;
    try { await api(`${base}/${d.id}`, { method: 'DELETE' }); docs.reload(); } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Documents</ModuleTitle>
        <button className="btn" onClick={() => navigate('/ai-assistant', { state: { mode: 'documents' } })}><MessageSquareText size={16} />Ask your documents</button>
      </div>
      <p className="text-sm text-2">Upload requirement specs, user stories or test plans. QASaathi reads them, and the AI assistant can then answer questions with quotes from them, find requirements in them, or use them to write test cases.</p>

      {!readOnly && (
        <label className={`card flex cursor-pointer flex-col items-center gap-2 border-2 border-dashed py-8 text-center text-sm ${busy ? 'opacity-60' : 'hover:border-[var(--brand)] hover:bg-[var(--card-hover)]'}`}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); send([...e.dataTransfer.files]); }}>
          <span className="chip size-14" style={{ '--chip': 'var(--m-documents)' }}><Upload size={26} /></span>
          <span className="font-medium">{busy ? 'Reading documents…' : 'Drop files here or click to upload'}</span>
          <span className="text-2">PDF, Word (.docx), text (.txt) or Markdown (.md) · up to 10 MB each</span>
          <input type="file" multiple className="sr-only" disabled={busy} aria-label="Upload documents" accept=".pdf,.docx,.txt,.md,.markdown"
            onChange={(e) => { send([...e.target.files]); e.target.value = ''; }} />
        </label>
      )}

      <Async state={docs}>{({ documents, embeddings }) => (
        <>
          <p className="text-xs text-2" data-testid="search-mode">
            {embeddings.provider ? 'Search finds the words you type and passages with a similar meaning.' : 'Search finds passages that contain the words you type.'}
            {!embeddings.provider && user.role === 'ADMIN' && <> Admin: to also search by meaning, set <code>EMBEDDINGS_PROVIDER</code> on the server.</>}
          </p>
          {documents.length === 0 ? <div className="card text-center text-sm text-2">No documents yet.</div> : (
            <div className="card overflow-x-auto !p-0">
              <table className="stack w-full">
                <thead><tr>{['Document', 'Status', 'Pages', 'Passages', 'Size', 'Uploaded', 'Actions'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{documents.map((d) => (
                  <tr key={d.id}>
                    <td className="td main"><span className="flex items-center gap-2"><FileText size={16} />{d.name}</span>
                      {d.requirements?.length > 0 && <span className="block text-xs text-2">Requirements: {d.requirements.slice(0, 5).map((r, i) => <span key={r.code}>{i > 0 && ', '}<Link className="link" to={`/requirements/${r.code}`}>{r.code}</Link></span>)}{d.requirements.length > 5 && ` and ${d.requirements.length - 5} more`}</span>}
                      {d.error && <span className="block text-xs text-fail">{d.error}</span>}
                      {d.embeddingError && <span className="block text-xs text-warn">{d.embeddingError}</span>}</td>
                    <td className="td"><Badge value={d.status === 'READY' ? 'READY' : 'NOT_READABLE'} /></td>
                    <td className="td" data-label="Pages">{d.pages || '—'}</td>
                    <td className="td" data-label="Passages">{d.chunkCount}</td>
                    <td className="td whitespace-nowrap">{size(d.size)}</td>
                    <td className="td whitespace-nowrap text-xs">{d.uploadedBy.name}<br />{dateOnly(d.createdAt)}</td>
                    <td className="td actions"><div className="flex gap-1">
                      {d.status === 'READY' && <button className="btn-soft btn-sm" onClick={() => setViewing(d)}>View</button>}
                      <RowMenu label={d.name} items={[
                        d.status === 'READY' && { label: 'Ask about it', icon: MessageSquareText, onClick: () => navigate('/ai-assistant', { state: { mode: 'documents', documentIds: [d.id] } }) },
                        d.status === 'READY' && !readOnly && { label: 'Find requirements', icon: ListChecks, onClick: () => setExtracting(d) },
                        { label: 'Download', icon: Download, href: `/api${base}/${d.id}/download`, download: true },
                        !readOnly && { label: 'Delete', icon: Trash2, danger: true, onClick: () => remove(d) },
                      ]} />
                    </div></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}</Async>

      <section className="card space-y-2">
        <h2 className="font-semibold">Search inside documents</h2>
        <p className="text-xs text-2">See which passages the AI assistant would use to answer a question.</p>
        <form onSubmit={search} className="flex gap-2">
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. account lockout after failed attempts *" aria-label="Search documents" required />
          <button className="btn-primary"><Search size={16} />Search</button>
        </form>
        {found && (found.results.length === 0 ? <p className="text-sm text-2">No passage matches. Searched {found.searched} passages.</p> : (
          <ol className="space-y-2 text-sm" data-testid="search-results">{found.results.map((r, i) => (
            <li key={r.id} className="tile">
              <p className="text-xs text-2">[{i + 1}] <b>{r.documentName}</b>{r.page ? ` · page ${r.page}` : ''}{r.heading ? ` · ${r.heading}` : ''}</p>
              <p className="whitespace-pre-wrap">{r.text.length > 500 ? `${r.text.slice(0, 500)}…` : r.text}</p>
            </li>
          ))}</ol>
        ))}
      </section>

      {viewing && <ViewChunks base={base} doc={viewing} onClose={() => setViewing(null)} />}
      {extracting && <ExtractRequirements base={base} projectId={project.id} doc={extracting} onClose={() => setExtracting(null)} />}
    </div>
  );
}

function ViewChunks({ base, doc, onClose }) {
  const state = useLoad(`${base}/${doc.id}`);
  return (
    <Modal title={doc.name} onClose={onClose}>
      <Async state={state}>{(d) => (
        <div className="max-h-[65vh] space-y-2 overflow-y-auto text-sm">
          <p className="text-xs text-2">{d.chunkCount} passages · {d.characters.toLocaleString()} characters</p>
          {d.chunks.map((c) => (
            <div key={c.index} className="tile">
              <p className="text-xs text-2">Passage {c.index + 1}{c.page ? ` · page ${c.page}` : ''}{c.heading ? ` · ${c.heading}` : ''}</p>
              <p className="whitespace-pre-wrap">{c.text}</p>
            </div>
          ))}
        </div>
      )}</Async>
    </Modal>
  );
}

function ExtractRequirements({ base, projectId, doc, onClose }) {
  const { toast } = useUi();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: false, data: null });
  const [chosen, setChosen] = useState(new Set());
  const run = async () => {
    setState({ loading: true, data: null });
    try {
      const data = await api(`${base}/${doc.id}/extract-requirements`, { method: 'POST' });
      setState({ loading: false, data }); setChosen(new Set(data.requirements.map((_, i) => i)));
    } catch (err) { toast(err.message, 'error'); setState({ loading: false, data: null }); }
  };
  const save = async () => {
    try {
      const items = state.data.requirements.filter((_, i) => chosen.has(i));
      const { codes } = await api(`/projects/${projectId}/requirements/bulk`, { method: 'POST', body: { items, documentId: doc.id } });
      toast(`Added ${codes.length} requirements`); onClose(); navigate('/requirements');
    } catch (err) { toast(err.message, 'error'); }
  };
  const toggle = (i) => setChosen((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  return (
    <Modal title={`Extract requirements — ${doc.name}`} onClose={onClose}>
      {!state.data && (
        <div className="space-y-3 text-sm">
          <p>The AI reads the document and proposes testable requirements. You review them before anything is saved.</p>
          <button className="btn-primary" onClick={run} disabled={state.loading}>{state.loading ? 'Reading the document… (up to a minute)' : 'Extract requirements'}</button>
        </div>
      )}
      {state.data && (
        <div className="space-y-3 text-sm">
          {state.data.truncated && <p className="text-warn">The document is long, so only its first part was read.</p>}
          <div className="max-h-[55vh] space-y-2 overflow-y-auto" data-testid="extracted">
            {state.data.requirements.map((r, i) => (
              <label key={i} className={`flex gap-2 tile ${chosen.has(i) ? '' : 'opacity-50'}`}>
                <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} aria-label={`Keep ${r.title}`} />
                <span><b>{r.title}</b> <Badge value={r.priority} /> <span className="text-xs text-2">{r.module}</span>
                  {r.acceptanceCriteria && <span className="block whitespace-pre-wrap text-xs text-2">{r.acceptanceCriteria}</span>}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-between"><span className="text-xs text-2">{state.data.provider} · {state.data.model}</span>
            <button className="btn-primary" disabled={!chosen.size} onClick={save}>Add {chosen.size} to Requirements</button></div>
        </div>
      )}
    </Modal>
  );
}
