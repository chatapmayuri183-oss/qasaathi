import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../App.jsx';
import { Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { api, label, upload } from '../lib/api.js';
import { useFilters } from '../lib/filters.js';
import { Async, Badge, Field, FilterBar, Modal, Pager, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'].map((p) => ({ value: p, label: p }));
const STATUSES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'FIXED', 'RETEST', 'VERIFIED', 'CLOSED', 'REOPENED'];

const REASONS = [
  { value: 'DUPLICATE', label: 'Duplicate of another bug' }, { value: 'NOT_A_BUG', label: 'Not a bug (works as intended)' },
  { value: 'WONT_FIX', label: 'Will not be fixed' }, { value: 'CANNOT_REPRODUCE', label: 'Cannot be reproduced' },
];
const reasonText = (v) => (v === 'FIXED' ? 'Fixed' : REASONS.find((r) => r.value === v)?.label || label(v));

export default function Bugs() {
  const { project, readOnly } = useApp();
  const { code: open } = useParams(); // /bugs/SHOP-BUG-001 opens that bug
  const { toast } = useUi();
  const location = useLocation();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const [query, set, search] = useFilters({ search: '', status: '', severity: '', archived: '', sort: 'createdAt', page: 1 });
  const list = useLoad(`${base}/bugs?${search}`);
  const detail = useLoad(base);
  const [creating, setCreating] = useState(location.state?.draft || null);
  const setOpen = (code) => navigate({ pathname: `/bugs${code ? `/${code}` : ''}`, search: window.location.search });
  const members = [{ value: '', label: 'Unassigned' }, ...(detail.data?.members.map((m) => ({ value: m.id, label: m.name })) || [])];
  const closeCreate = () => { setCreating(null); navigate('.', { replace: true, state: null }); };

  const create = async (e) => {
    const form = new FormData(e.currentTarget);
    const files = form.getAll('files').filter((f) => f.size);
    form.delete('files');
    const body = { ...formData(e), testCaseId: creating.testCaseId || null, executionId: creating.executionId || null };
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
      <FilterBar columns="sm:grid-cols-4" active={['status', 'severity'].filter((k) => query[k]).length}
        search={<input className="input" placeholder="Search bugs" aria-label="Search" value={query.search} onChange={(e) => set({ search: e.target.value })} />}>
        {[['status', 'All statuses', STATUSES], ['severity', 'All severities', SEVERITIES]].map(([name, text, values]) => (
          <select key={name} className="input" aria-label={`Filter by ${name}`} value={query[name]} onChange={(e) => set({ [name]: e.target.value })}>
            <option value="">{text}</option>{values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
          </select>
        ))}
        <select className="input" aria-label="Sort by" value={query.sort} onChange={(e) => set({ sort: e.target.value })}>
          <option value="createdAt">Newest first</option><option value="severity">Severity</option><option value="priority">Priority</option><option value="status">Status</option>
        </select>
      </FilterBar>
      <label className="flex w-fit items-center gap-2 text-sm"><input type="checkbox" checked={!!query.archived} onChange={(e) => set({ archived: e.target.checked ? '1' : '' })} />Show archived bugs</label>
      <Async state={list} isEmpty={(d) => !d.total} empty={query.archived ? 'Nothing is archived.' : 'No bugs match.'}>{(d) => (
        <>
          <div className="card overflow-x-auto !p-0">
            <table className="stack w-full">
              <thead><tr>{['ID', 'Title', 'Severity', 'Priority', 'Status', 'Assignee'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((b) => (
                <tr key={b.id}>
                  <td className="td whitespace-nowrap font-mono text-xs">{b.code}</td>
                  <td className="td main"><button className="text-left link" onClick={() => setOpen(b.code)}>{b.title}</button></td>
                  <td className="td"><Badge value={b.severity} /></td><td className="td"><Badge value={b.priority} /></td>
                  <td className="td"><Badge value={b.status} />{b.resolution && b.resolution !== 'FIXED' && <span className="block text-xs text-2">{reasonText(b.resolution)}</span>}</td><td className="td" data-label="Assignee">{b.assignee?.name || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pager data={d} onPage={(page) => set({ page })} />
        </>
      )}</Async>

      {creating && (
        <Modal title="Report bug" draft={`bug-new-${project.id}-${creating.testCaseId || creating.title || ''}`} onClose={closeCreate}>
          <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
            <BugFields bug={{ environment: project.environment, ...creating }} members={members} />
            <label className="text-sm sm:col-span-2"><span className="mb-1 block font-medium">Attachments (screenshots, logs, PDF · up to 5 MB each)</span>
              <input type="file" name="files" multiple accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.log,.csv,.json,.md,.har,.xml" className="text-sm" /></label>
            <div className="text-right sm:col-span-2"><button className="btn-primary">Submit bug</button></div>
          </form>
        </Modal>
      )}
      {open && <BugDetail key={open} path={`${base}/bugs/${open}`} members={members} readOnly={readOnly} onClose={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

/** The fields of the report and edit forms. */
const BugFields = ({ bug, members }) => (
  <>
    <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} maxLength={200} defaultValue={bug.title} /></div>
    <Field name="severity" label="Severity" options={SEVERITIES} defaultValue={bug.severity || 'MEDIUM'} />
    <Field name="priority" label="Priority" options={PRIORITIES} defaultValue={bug.priority || 'P2'} />
    <Field name="module" label="Module" defaultValue={bug.module} />
    <Field name="environment" label="Environment" defaultValue={bug.environment} />
    {members && <Field name="assigneeId" label="Assign to" options={members} />}
    <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" defaultValue={bug.description} /></div>
    <div className="sm:col-span-2"><Field name="steps" label="Steps to reproduce" as="textarea" defaultValue={bug.steps} /></div>
    <Field name="expectedResult" label="Expected result" as="textarea" defaultValue={bug.expectedResult} />
    <Field name="actualResult" label="Actual result" as="textarea" defaultValue={bug.actualResult} />
  </>
);

function CloseWithReason({ bug, onSave, onCancel }) {
  const [reason, setReason] = useState('DUPLICATE');
  return (
    <form className="tile grid gap-3 sm:grid-cols-2" aria-label="Close with a reason" onSubmit={(e) => onSave(formData(e))}>
      <Field name="resolution" label="Reason" options={REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
      {reason === 'DUPLICATE' && <Field name="duplicateOf" label="ID of the other bug" required placeholder={`${bug.code.replace(/\d+$/, '')}001`} />}
      <div className="flex gap-2 sm:col-span-2"><button className="btn-primary">Close bug</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function BugDetail({ path, members, readOnly, onClose }) {
  const state = useLoad(path);
  const { owner } = useApp();
  const [mode, setMode] = useState(null); // 'edit' or 'close'
  const { toast, confirm } = useUi();
  const act = async (url, options, message) => {
    try { await api(url, options); await state.reload(); toast(message); return true; }
    catch (err) { toast(err.message, 'error'); return false; }
  };
  const comment = async (e) => {
    const body = formData(e); const form = e.currentTarget;
    if (await act(`${path}/comments`, { method: 'POST', body }, 'Comment added')) form.reset();
  };
  const remove = async (b) => {
    const forGood = !!b.archivedAt;
    if (!(await confirm(forGood ? `Delete ${b.code} with its comments and files for good? This cannot be undone.` : `Archive ${b.code}? It leaves the list and can be restored at any time.`, forGood ? 'Delete for good' : 'Archive'))) return;
    try { await api(`${path}${forGood ? '?permanent=1' : ''}`, { method: 'DELETE' }); toast(forGood ? 'Bug deleted for good' : 'Bug archived'); onClose(); } catch (err) { toast(err.message, 'error'); }
  };
  const patch = async (body, message) => { if (await act(path, { method: 'PATCH', body }, message)) setMode(null); };
  // Someone who left the project, or a site admin, is not in the member list but can still be the assignee.
  const withCurrent = (b) => (b.assignee && !members.some((m) => m.value === b.assigneeId) ? [...members, { value: b.assigneeId, label: b.assignee.name }] : members);

  if (mode === 'edit' && state.data) {
    return (
      <Modal key="edit" title={`Edit ${state.data.code}`} draft={`bug-${state.data.id}`} onClose={() => setMode(null)}>
        <form onSubmit={(e) => patch(formData(e), 'Bug saved')} className="grid gap-3 sm:grid-cols-2">
          <BugFields bug={state.data} />
          <div className="text-right sm:col-span-2"><button className="btn-primary">Save bug</button></div>
        </form>
      </Modal>
    );
  }

  return (
    <Modal title="Bug details" onClose={onClose}>
      <Async state={state}>{(b) => (
        <div className="space-y-3 text-sm">
          <p className="font-semibold">{b.code} — {b.title}</p>
          {b.archivedAt && <p className="callout">This bug is archived.</p>}
          <div className="flex flex-wrap items-center gap-2"><Badge value={b.status} /><Badge value={b.severity} /><Badge value={b.priority} />
            {b.resolution && <span>{reasonText(b.resolution)}{b.duplicateOf && <>: <Link className="link" to={`/bugs/${b.duplicateOf.code}`}>{b.duplicateOf.code}</Link> {b.duplicateOf.title}</>}</span>}</div>
          <p className="text-2">Reported by {b.createdBy.name}{b.testCase && <> · from <Link className="link" to={`/test-cases/${b.testCase.code}`}>{b.testCase.code}</Link></>}
            {b.execution && <>{b.execution.run && <> in <Link className="link" to={`/test-runs/${b.execution.run.code}`}>{b.execution.run.code}</Link></>}{b.execution.build && ` · build ${b.execution.build}`}</>}
            {(b.environment || b.module) && ` · ${[b.module, b.environment].filter(Boolean).join(' · ')}`}</p>
          {!readOnly && b.testCase && ['FIXED', 'RETEST'].includes(b.status) && (
            <p className="callout flex flex-wrap items-center gap-2">This bug is marked fixed. Run its test again to check it.
              <Link className="btn-primary btn-sm ml-auto" to={`/test-cases/${b.testCase.code}`}>Run {b.testCase.code}</Link></p>
          )}
          {[['Description', b.description], ['Steps to reproduce', b.steps], ['Expected', b.expectedResult], ['Actual', b.actualResult]]
            .filter(([, v]) => v).map(([k, v]) => <div key={k}><b>{k}</b><p className="whitespace-pre-wrap">{v}</p></div>)}
          {!readOnly && !b.archivedAt && <>
            <Field name="assignee" label="Assignee" options={withCurrent(b)} value={b.assigneeId || ''} onChange={(e) => act(path, { method: 'PATCH', body: { assigneeId: e.target.value || null } }, 'Assignee updated')} />
            <div className="flex flex-wrap items-center gap-2"><b>Move to:</b>
              {b.nextStatuses.map((s) => <button key={s} className="btn" onClick={() => act(path, { method: 'PATCH', body: { status: s } }, `Moved to ${label(s)}`)}>{label(s)}</button>)}
              {b.status !== 'CLOSED' && <button className="btn" onClick={() => setMode('close')}>Close without a fix…</button>}
            </div>
            {mode === 'close' && <CloseWithReason bug={b} onCancel={() => setMode(null)} onSave={(body) => patch(body, `${b.code} closed`)} />}
          </>}
          <Attachments path={path} bug={b} readOnly={readOnly} onChange={state.reload} />
          <h3 className="font-semibold">Comments</h3>
          {b.comments.length === 0 && <p className="text-2">No comments yet.</p>}
          {b.comments.map((c) => <p key={c.id}><b>{c.author.name}:</b> {c.body}</p>)}
          {!readOnly && <>
            <form onSubmit={comment} className="flex gap-2"><input className="input" name="body" aria-label="Comment" placeholder="Add a comment *" required /><button className="btn">Comment</button></form>
            <div className="flex flex-wrap gap-2">
              {b.archivedAt ? <>
                <button className="btn" onClick={() => act(`${path}/restore`, { method: 'POST' }, `${b.code} restored`)}>Restore</button>
                {owner && <button className="btn-danger" onClick={() => remove(b)}>Delete for good</button>}
              </> : <>
                <button className="btn" onClick={() => setMode('edit')}>Edit bug</button>
                <button className="btn-danger" onClick={() => remove(b)}>Archive bug</button>
              </>}
            </div>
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
            <figure key={a.id} className="tile text-xs">
              {a.mimeType.startsWith('image/')
                ? <a href={`/api${path}/attachments/${a.id}`} target="_blank" rel="noreferrer"><img src={`/api${path}/attachments/${a.id}`} alt={a.fileName} className="h-24 w-full rounded object-cover" /></a>
                : <div className="flex h-24 items-center justify-center rounded-lg surface-2 text-brand"><FileText size={32} /></div>}
              <figcaption className="mt-1 truncate" title={a.fileName}>{a.fileName}</figcaption>
              <p className="text-2">{fmtSize(a.size)} · {a.uploadedBy.name}</p>
              <div className="mt-1 flex gap-1">
                <a className="btn btn-sm !px-2" href={`/api${path}/attachments/${a.id}?download=1`} download={a.fileName} aria-label={`Download ${a.fileName}`}><Download size={12} /></a>
                {!readOnly && <button className="btn-danger btn-sm !px-2" onClick={() => remove(a)} aria-label={`Delete ${a.fileName}`}><Trash2 size={12} /></button>}
              </div>
            </figure>
          ))}
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-2">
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
