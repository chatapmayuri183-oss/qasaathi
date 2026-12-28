import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../App.jsx';
import { Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { api, label, upload } from '../lib/api.js';
import { Async, Badge, Field, Modal, Pager, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'].map((p) => ({ value: p, label: p }));
const STATUSES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'VERIFIED', 'CLOSED', 'REOPENED'];

export default function Bugs() {
  const { project, readOnly } = useApp();
  const { toast } = useUi();
  const location = useLocation();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const [query, setQuery] = useState({ search: '', status: '', severity: '', sort: 'createdAt', page: 1 });
  const list = useLoad(`${base}/bugs?${new URLSearchParams(Object.entries(query).filter(([, v]) => v))}`);
  const detail = useLoad(base);
  const [creating, setCreating] = useState(location.state?.draft || null);
  const [open, setOpen] = useState(null);
  const members = [{ value: '', label: 'Unassigned' }, ...(detail.data?.members.map((m) => ({ value: m.id, label: m.name })) || [])];
  const closeCreate = () => { setCreating(null); navigate('.', { replace: true, state: null }); };

  const create = async (e) => {
    const form = new FormData(e.currentTarget);
    const files = form.getAll('files').filter((f) => f.size);
    form.delete('files');
    const body = { ...formData(e), testCaseId: creating.testCaseId || null };
    delete body.files;
    try {
      const bug = await api(`${base}/bugs`, { method: 'POST', body });
      const failed = [];
      for (const file of files) { try { await upload(`${base}/bugs/${bug.id}/attachments`, file); } catch (err) { failed.push(err.message); } }
      closeCreate(); list.reload();
      toast(failed.length ? `Bug reported, but ${failed.length} file(s) were not attached: ${failed[0]}` : 'Bug reported', failed.length ? 'error' : 'success');
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <>
      <div className="flex items-center justify-between">
        <ModuleTitle>Bug Management</ModuleTitle>
        {!readOnly && <button className="btn-primary" onClick={() => setCreating({})}>Report bug</button>}
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <input className="input" placeholder="Search bugs" aria-label="Search" value={query.search} onChange={(e) => setQuery({ ...query, search: e.target.value, page: 1 })} />
        {[['status', 'All statuses', STATUSES], ['severity', 'All severities', SEVERITIES]].map(([name, text, values]) => (
          <select key={name} className="input" aria-label={`Filter by ${name}`} value={query[name]} onChange={(e) => setQuery({ ...query, [name]: e.target.value, page: 1 })}>
            <option value="">{text}</option>{values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
          </select>
        ))}
        <select className="input" aria-label="Sort by" value={query.sort} onChange={(e) => setQuery({ ...query, sort: e.target.value })}>
          <option value="createdAt">Newest first</option><option value="severity">Severity</option><option value="priority">Priority</option><option value="status">Status</option>
        </select>
      </div>
      <Async state={list} isEmpty={(d) => !d.total} empty="No bugs match.">{(d) => (
        <>
          <div className="card overflow-x-auto !p-0">
            <table className="w-full">
              <thead><tr>{['ID', 'Title', 'Severity', 'Priority', 'Status', 'Assignee'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((b) => (
                <tr key={b.id}>
                  <td className="td whitespace-nowrap font-mono text-xs">{b.code}</td>
                  <td className="td"><button className="text-left text-indigo-600 underline dark:text-indigo-400" onClick={() => setOpen(b.id)}>{b.title}</button></td>
                  <td className="td"><Badge value={b.severity} /></td><td className="td"><Badge value={b.priority} /></td>
                  <td className="td"><Badge value={b.status} /></td><td className="td">{b.assignee?.name || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pager data={d} onPage={(page) => setQuery({ ...query, page })} />
        </>
      )}</Async>

      {creating && (
        <Modal title="Report bug" onClose={closeCreate}>
          <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} defaultValue={creating.title} /></div>
            <Field name="severity" label="Severity" options={SEVERITIES} defaultValue="MEDIUM" />
            <Field name="priority" label="Priority" options={PRIORITIES} defaultValue="P2" />
            <Field name="module" label="Module" defaultValue={creating.module} />
            <Field name="environment" label="Environment" defaultValue={project.environment} />
            <Field name="assigneeId" label="Assign to" options={members} />
            <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" /></div>
            <div className="sm:col-span-2"><Field name="steps" label="Steps to reproduce" as="textarea" defaultValue={creating.steps} /></div>
            <Field name="expectedResult" label="Expected result" as="textarea" defaultValue={creating.expectedResult} />
            <Field name="actualResult" label="Actual result" as="textarea" defaultValue={creating.actualResult} />
            <label className="text-sm sm:col-span-2"><span className="mb-1 block font-medium">Attachments (screenshots, logs, PDF · up to 5 MB each)</span>
              <input type="file" name="files" multiple accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.log,.csv,.json,.md,.har,.xml" className="text-sm" /></label>
            <div className="text-right sm:col-span-2"><button className="btn-primary">Submit bug</button></div>
          </form>
        </Modal>
      )}
      {open && <BugDetail path={`${base}/bugs/${open}`} members={members} readOnly={readOnly} onClose={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

function BugDetail({ path, members, readOnly, onClose }) {
  const state = useLoad(path);
  const { toast, confirm } = useUi();
  const act = async (url, options, message) => {
    try { await api(url, options); await state.reload(); toast(message); return true; }
    catch (err) { toast(err.message, 'error'); return false; }
  };
  const comment = async (e) => {
    const body = formData(e); const form = e.currentTarget;
    if (await act(`${path}/comments`, { method: 'POST', body }, 'Comment added')) form.reset();
  };
  const remove = async () => {
    if (!(await confirm('Delete this bug permanently?'))) return;
    try { await api(path, { method: 'DELETE' }); toast('Bug deleted'); onClose(); } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <Modal title="Bug details" onClose={onClose}>
      <Async state={state}>{(b) => (
        <div className="space-y-3 text-sm">
          <p className="font-semibold">{b.code} — {b.title}</p>
          <div className="flex flex-wrap gap-2"><Badge value={b.status} /><Badge value={b.severity} /><Badge value={b.priority} /></div>
          <p className="text-slate-500">Reported by {b.createdBy.name}{b.testCase && ` · from ${b.testCase.code}`}</p>
          {[['Description', b.description], ['Steps to reproduce', b.steps], ['Expected', b.expectedResult], ['Actual', b.actualResult]]
            .filter(([, v]) => v).map(([k, v]) => <div key={k}><b>{k}</b><p className="whitespace-pre-wrap">{v}</p></div>)}
          {!readOnly && <>
            <Field name="assignee" label="Assignee" options={members} value={b.assigneeId || ''} onChange={(e) => act(path, { method: 'PATCH', body: { assigneeId: e.target.value || null } }, 'Assignee updated')} />
            <div className="flex flex-wrap items-center gap-2"><b>Move to:</b>
              {b.nextStatuses.map((s) => <button key={s} className="btn" onClick={() => act(path, { method: 'PATCH', body: { status: s } }, `Moved to ${label(s)}`)}>{label(s)}</button>)}
            </div>
          </>}
          <Attachments path={path} bug={b} readOnly={readOnly} onChange={state.reload} />
          <h3 className="font-semibold">Comments</h3>
          {b.comments.length === 0 && <p className="text-slate-500">No comments yet.</p>}
          {b.comments.map((c) => <p key={c.id}><b>{c.author.name}:</b> {c.body}</p>)}
          {!readOnly && <>
            <form onSubmit={comment} className="flex gap-2"><input className="input" name="body" aria-label="Comment" placeholder="Add a comment *" required /><button className="btn">Comment</button></form>
            <button className="btn-danger" onClick={remove}>Delete bug</button>
          </>}
        </div>
      )}</Async>
    </Modal>
  );
}

const fmtSize = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

function Attachments({ path, bug, readOnly, onChange }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const send = async (files) => {
    if (!files.length) return;
    setBusy(true);
    let done = 0;
    for (const file of files) {
      try { await upload(`${path}/attachments`, file, file.name === 'image.png' ? `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png` : file.name); done += 1; }
      catch (err) { toast(err.message, 'error'); }
    }
    setBusy(false);
    if (done) { toast(`${done} file${done > 1 ? 's' : ''} attached`); onChange(); }
  };
  const remove = async (a) => {
    if (!(await confirm(`Delete ${a.fileName}?`))) return;
    try { await api(`${path}/attachments/${a.id}`, { method: 'DELETE' }); onChange(); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <div className="space-y-2" onPaste={readOnly ? undefined : (e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); send(files); } }}>
      <h3 className="font-semibold">Attachments ({bug.attachments.length})</h3>
      {bug.attachments.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="attachments">
          {bug.attachments.map((a) => (
            <figure key={a.id} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
              {a.mimeType.startsWith('image/')
                ? <a href={`/api${path}/attachments/${a.id}`} target="_blank" rel="noreferrer"><img src={`/api${path}/attachments/${a.id}`} alt={a.fileName} className="h-24 w-full rounded object-cover" /></a>
                : <div className="flex h-24 items-center justify-center rounded bg-slate-100 dark:bg-slate-800"><FileText size={32} /></div>}
              <figcaption className="mt-1 truncate" title={a.fileName}>{a.fileName}</figcaption>
              <p className="text-slate-500">{fmtSize(a.size)} · {a.uploadedBy.name}</p>
              <div className="mt-1 flex gap-1">
                <a className="btn !px-2 !py-1" href={`/api${path}/attachments/${a.id}?download=1`} download={a.fileName} aria-label={`Download ${a.fileName}`}><Download size={12} /></a>
                {!readOnly && <button className="btn-danger !px-2 !py-1" onClick={() => remove(a)} aria-label={`Delete ${a.fileName}`}><Trash2 size={12} /></button>}
              </div>
            </figure>
          ))}
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <label className="btn cursor-pointer"><Paperclip size={14} />{busy ? 'Uploading…' : 'Attach files'}
            <input type="file" multiple className="sr-only" disabled={busy} aria-label="Attach files"
              accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.log,.csv,.json,.md,.har,.xml"
              onChange={(e) => { send([...e.target.files]); e.target.value = ''; }} /></label>
          <span>or click here and press Ctrl+V to paste a screenshot · PNG, JPEG, GIF, WebP, PDF, text · 5 MB each, 10 per bug</span>
        </div>
      )}
    </div>
  );
}
