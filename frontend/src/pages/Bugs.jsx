import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../App.jsx';
import EnvironmentField from '../components/EnvironmentField.jsx';
import Attachments, { ACCEPT } from '../components/Attachments.jsx';
import BugTimeline from '../components/BugTimeline.jsx';
import { BulkBar, BulkSelect, pickAll, pickOne } from '../components/BulkBar.jsx';
import JiraLink from '../components/JiraLink.jsx';
import { CustomInputs, CustomValues, customFilters, readCustom, useCustomFields } from '../components/CustomFields.jsx';
import CopyLink from '../components/CopyLink.jsx';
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
const MISSED = [
  { value: '', label: 'Not decided yet' }, { value: 'NO_TEST', label: 'No test case covered it' }, { value: 'NOT_RUN', label: 'A test case exists, but it was not run' },
  { value: 'TOO_SHALLOW', label: 'The test case did not look closely enough' }, { value: 'ENVIRONMENT', label: 'Only happens with other data or devices' }, { value: 'OTHER', label: 'Another reason' },
];
const FOUND_BY = [{ value: 'TESTING', label: 'Our testing' }, { value: 'CUSTOMER', label: 'A customer, after release' }];
const reasonText = (v) => (v === 'FIXED' ? 'Fixed' : REASONS.find((r) => r.value === v)?.label || label(v));

export default function Bugs() {
  const { project, bugsReadOnly: readOnly } = useApp();
  const { code: open } = useParams(); // /bugs/SHOP-BUG-001 opens that bug
  const { toast, confirm } = useUi();
  const [picked, setPicked] = useState([]);
  const location = useLocation();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const [query, set, search] = useFilters({ search: '', status: '', severity: '', custom: '', archived: '', sort: 'createdAt', page: 1 });
  const list = useLoad(`${base}/bugs?${search}`);
  const detail = useLoad(base);
  const fields = useCustomFields(project.id, 'BUG');
  const ownFilters = customFilters(fields);
  const [creating, setCreating] = useState(location.state?.draft || null);
  const jira = useLoad(`${base}/jira`);
  const setOpen = (code) => navigate({ pathname: `/bugs${code ? `/${code}` : ''}`, search: window.location.search });
  const members = [{ value: '', label: 'Unassigned' }, ...(detail.data?.members.map((m) => ({ value: m.id, label: m.name })) || [])];
  const closeCreate = () => { setCreating(null); navigate('.', { replace: true, state: null }); };

  const bulk = async (body, what) => {
    try {
      const { changed, skipped } = await api(`${base}/bugs/bulk`, { method: 'POST', body: { ids: picked, ...body } });
      toast(`${changed} bug${changed === 1 ? '' : 's'} ${what}${skipped ? `. ${skipped} could not make this move from the status they have now` : ''}`, changed ? 'success' : 'error');
      setPicked([]); list.reload();
    } catch (err) { toast(err.message, 'error'); }
  };

  const create = async (e) => {
    const form = new FormData(e.currentTarget);
    const files = form.getAll('files').filter((f) => f.size);
    form.delete('files');
    const body = { ...readCustom(formData(e), fields), testCaseId: creating.testCaseId || null, executionId: creating.executionId || null };
    const toJira = body.toJira; delete body.files; delete body.toJira;
    try {
      const bug = await api(`${base}/bugs`, { method: 'POST', body });
      const failed = [];
      for (const file of files) { try { await upload(`${base}/bugs/${bug.id}/attachments`, file); } catch (err) { failed.push(err.message); } }
      if (toJira) { try { await api(`${base}/bugs/${bug.id}/jira`, { method: 'POST', body: {} }); } catch (err) { toast(`The bug is saved here, but not in Jira: ${err.message}`, 'error'); } }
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
      <FilterBar columns="sm:grid-cols-4" active={['status', 'severity', 'custom'].filter((k) => query[k]).length}
        search={<input className="input" placeholder="Search bugs" aria-label="Search" value={query.search} onChange={(e) => set({ search: e.target.value })} />}>
        {[['status', 'All statuses', STATUSES], ['severity', 'All severities', SEVERITIES]].map(([name, text, values]) => (
          <select key={name} className="input" aria-label={`Filter by ${name}`} value={query[name]} onChange={(e) => set({ [name]: e.target.value })}>
            <option value="">{text}</option>{values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
          </select>
        ))}
        {ownFilters.length > 0 && <select className="input" aria-label="Filter by your own fields" value={query.custom} onChange={(e) => set({ custom: e.target.value })}><option value="">All own fields</option>{ownFilters.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
        <select className="input" aria-label="Sort by" value={query.sort} onChange={(e) => set({ sort: e.target.value })}>
          <option value="createdAt">Newest first</option><option value="severity">Severity</option><option value="priority">Priority</option><option value="status">Status</option>
        </select>
      </FilterBar>
      <label className="flex w-fit items-center gap-2 text-sm"><input type="checkbox" checked={!!query.archived} onChange={(e) => set({ archived: e.target.checked ? '1' : '' })} />Show archived bugs</label>
      <Async state={list} isEmpty={(d) => !d.total} empty={query.archived ? 'Nothing is archived.' : 'No bugs match.'}>{(d) => (
        <>
          {!readOnly && !query.archived && <BulkBar count={picked.length} onClear={() => setPicked([])}>
            <BulkSelect label="Assign to…" options={[{ value: 'none', label: 'Nobody' }, ...members.slice(1)]} onChoose={(v) => bulk({ assigneeId: v === 'none' ? null : v }, 'assigned')} />
            <BulkSelect label="Move to…" options={STATUSES.slice(1).map((s) => ({ value: s, label: label(s) }))} onChoose={(status) => bulk({ status }, `moved to ${label(status)}`)} />
            <BulkSelect label="Severity…" options={SEVERITIES.map((s) => ({ value: s, label: label(s) }))} onChoose={(severity) => bulk({ severity }, 'changed')} />
            <BulkSelect label="Priority…" options={PRIORITIES} onChoose={(priority) => bulk({ priority }, 'changed')} />
            <button className="btn btn-sm" onClick={async () => (await confirm(`Archive ${picked.length} bugs? You can restore them at any time.`, 'Archive')) && bulk({ archive: true }, 'archived')}>Archive</button>
          </BulkBar>}
          <div className="card overflow-x-auto !p-0">
            <table className="stack w-full">
              <thead><tr>{!readOnly && !query.archived && <th className="th w-8"><input type="checkbox" aria-label="Select all on this page" checked={d.items.every((b) => picked.includes(b.id))} onChange={() => setPicked(pickAll(picked, d.items.map((b) => b.id)))} /></th>}{['ID', 'Title', 'Severity', 'Priority', 'Status', 'Assignee'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((b) => (
                <tr key={b.id}>
                  {!readOnly && !query.archived && <td className="td"><input type="checkbox" aria-label={`Select ${b.code}`} checked={picked.includes(b.id)} onChange={() => setPicked(pickOne(picked, b.id))} /></td>}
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
            <BugFields bug={{ environment: project.environment, ...creating }} members={members} fields={fields} />
            <label className="text-sm sm:col-span-2"><span className="mb-1 block font-medium">Attachments (screenshots, logs, PDF · up to 5 MB each)</span>
              <input type="file" name="files" multiple accept={ACCEPT} className="text-sm" /></label>
            {jira.data?.connected && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="toJira" value="1" />Also create an issue in Jira ({jira.data.projectKey})</label>}
            <div className="text-right sm:col-span-2"><button className="btn-primary">Submit bug</button></div>
          </form>
        </Modal>
      )}
      {open && <BugDetail key={open} path={`${base}/bugs/${open}`} members={members} fields={fields} readOnly={readOnly} onClose={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

/** The fields of the report and edit forms. */
const BugFields = ({ bug, members, fields }) => (
  <>
    <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} maxLength={200} defaultValue={bug.title} /></div>
    <Field name="severity" label="Severity" options={SEVERITIES} defaultValue={bug.severity || 'MEDIUM'} />
    <Field name="priority" label="Priority" options={PRIORITIES} defaultValue={bug.priority || 'P2'} />
    <Field name="module" label="Module" defaultValue={bug.module} />
    <EnvironmentField defaultValue={bug.environment} />
    <Field name="foundBy" label="Found by" options={FOUND_BY} defaultValue={bug.foundBy || 'TESTING'} />
    {members && <Field name="assigneeId" label="Assign to" options={members} />}
    <CustomInputs fields={fields} values={bug.custom} />
    <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" defaultValue={bug.description} /></div>
    <div className="sm:col-span-2"><Field name="steps" label="Steps to reproduce" as="textarea" defaultValue={bug.steps} /></div>
    <Field name="expectedResult" label="Expected result" as="textarea" defaultValue={bug.expectedResult} />
    <Field name="actualResult" label="Actual result" as="textarea" defaultValue={bug.actualResult} />
  </>
);

/** A customer found it, so testing missed it: say why, and get a test case for it. */
function Missed({ bug, readOnly, onSave }) {
  const { readOnly: noCases } = useApp();
  const steps = (bug.steps || '').split('\n').map((s) => s.replace(/^\s*(\d+[.)]|[-*])\s*/, '').trim()).filter(Boolean);
  const draft = { fromBug: bug.code, title: bug.title, module: bug.module, type: 'REGRESSION', priority: bug.priority, steps: steps.length ? steps : undefined, expectedResult: bug.expectedResult, description: `A customer found this in ${bug.code}.` };
  return (
    <section className="tile space-y-3" aria-label="Why testing missed it">
      <h3 className="font-semibold">Why did testing miss it?</h3>
      {readOnly ? <p>{MISSED.find((m) => m.value === (bug.missedReason || '')).label}. {bug.missedNote}</p> : (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => onSave(formData(e))}>
          <Field name="missedReason" label="Reason" options={MISSED} defaultValue={bug.missedReason || ''} />
          <Field name="missedNote" label="What will you do differently?" defaultValue={bug.missedNote} maxLength={5000} />
          <div className="sm:col-span-2"><button className="btn btn-sm">Save reason</button></div>
        </form>
      )}
      {!noCases && !bug.testCase && <p className="flex flex-wrap items-center gap-2 border-t border-theme pt-3"><span className="mr-auto">There is no test case for this yet.</span>
        <Link className="btn-soft btn-sm" to="/test-cases" state={{ create: draft }}>Add the suggested test case</Link></p>}
    </section>
  );
}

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

function BugDetail({ path, members, fields, readOnly, onClose }) {
  const state = useLoad(path);
  const { owner } = useApp();
  const [mode, setMode] = useState(null); // 'edit' or 'close'
  const { toast, confirm } = useUi();
  const act = async (url, options, message) => {
    try { await api(url, options); await state.reload(); toast(message); return true; }
    catch (err) { toast(err.message, 'error'); return false; }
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
        <form onSubmit={(e) => patch(readCustom(formData(e), fields), 'Bug saved')} className="grid gap-3 sm:grid-cols-2">
          <BugFields bug={state.data} fields={fields} />
          <div className="text-right sm:col-span-2"><button className="btn-primary">Save bug</button></div>
        </form>
      </Modal>
    );
  }

  return (
    <Modal title="Bug details" onClose={onClose}>
      <Async state={state}>{(b) => (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><p className="mr-auto font-semibold">{b.code} — {b.title}</p><CopyLink path={`/bugs/${b.code}`} /></div>
          {b.archivedAt && <p className="callout">This bug is archived.</p>}
          <div className="flex flex-wrap items-center gap-2"><Badge value={b.status} /><Badge value={b.severity} /><Badge value={b.priority} />
            {b.resolution && <span>{reasonText(b.resolution)}{b.duplicateOf && <>: <Link className="link" to={`/bugs/${b.duplicateOf.code}`}>{b.duplicateOf.code}</Link> {b.duplicateOf.title}</>}</span>}</div>
          <p className="text-2">Reported by {b.createdBy.name}{b.testCase && <> · from <Link className="link" to={`/test-cases/${b.testCase.code}`}>{b.testCase.code}</Link></>}
            {b.execution && <>{b.execution.run && <> in <Link className="link" to={`/test-runs/${b.execution.run.code}`}>{b.execution.run.code}</Link></>}{b.execution.build && ` · build ${b.execution.build}`}</>}
            {(b.environment || b.module) && ` · ${[b.module, b.environment].filter(Boolean).join(' · ')}`}</p>
          {b.foundBy === 'CUSTOMER' && <><span className="tag tone-warn">Found by a customer</span><Missed key={b.updatedAt} bug={b} readOnly={readOnly} onSave={(body) => act(path, { method: 'PATCH', body }, 'Reason saved')} /></>}
          {!readOnly && b.testCase && ['FIXED', 'RETEST'].includes(b.status) && (
            <p className="callout flex flex-wrap items-center gap-2">This bug is marked fixed. Run its test again to check it.
              <Link className="btn-primary btn-sm ml-auto" to={`/test-cases/${b.testCase.code}`}>Run {b.testCase.code}</Link></p>
          )}
          <CustomValues fields={fields} values={b.custom} />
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
          <JiraLink path={path} bug={b} readOnly={readOnly} act={act} />
          <Attachments path={path} files={b.attachments} readOnly={readOnly} onChange={state.reload} />
          <BugTimeline path={path} bug={b} members={members.filter((m) => m.value).map((m) => ({ id: m.value, name: m.label }))} readOnly={readOnly} onChange={state.reload} />
          {!readOnly && <>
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
