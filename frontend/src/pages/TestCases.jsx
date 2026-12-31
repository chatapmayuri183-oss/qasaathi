import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, Copy, Pencil } from 'lucide-react';
import { useApp } from '../App.jsx';
import { BulkBar, BulkSelect, pickAll, pickOne } from '../components/BulkBar.jsx';
import { REVIEW, ReviewTag, reviewers } from '../components/CaseHistory.jsx';
import { CustomInputs, customFilters, readCustom, useCustomFields } from '../components/CustomFields.jsx';
import DataTable, { readTable } from '../components/DataTable.jsx';
import SharedSteps from '../components/SharedSteps.jsx';
import StepsEditor, { readSteps } from '../components/StepsEditor.jsx';
import Suites, { suiteOptions } from '../components/Suites.jsx';
import ExecuteCase from '../components/ExecuteCase.jsx';
import ImportCases from '../components/ImportCases.jsx';
import { useOpenOnArrival } from '../lib/arrival.js';
import { useFilters } from '../lib/filters.js';
import { api, label } from '../lib/api.js';
import { Async, Badge, Field, FilterBar, Modal, Pager, RowMenu, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const TYPES = ['FUNCTIONAL', 'POSITIVE', 'NEGATIVE', 'BOUNDARY', 'EDGE', 'REGRESSION', 'SMOKE', 'SANITY', 'UI'];
const STATUSES = ['NOT_RUN', 'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const all = (text, list) => [{ value: '', label: text }, ...list];

export default function TestCases() {
  const { project, projects, readOnly, owner, user } = useApp();
  const { code: running } = useParams(); // /test-cases/SHOP-TC-001 opens that test case
  const navigate = useNavigate();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}`;
  const [targetId, setTargetId] = useState(project.id); // project a NEW test case is created in
  const target = projects.data?.find((p) => p.id === targetId) || project;
  const targetDetail = useLoad(`/projects/${target.id}`);
  const [query, set, params] = useFilters({ search: '', status: '', priority: '', type: '', suiteId: '', review: '', custom: '', archived: '', recheck: '', sort: 'createdAt', order: 'desc', page: 1 });
  const list = useLoad(`${base}/testcases?${params}`);
  const detail = useLoad(base);
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const openCase = (code) => navigate({ pathname: `/test-cases${code ? `/${code}` : ''}`, search: window.location.search });
  useOpenOnArrival('create', (preset) => { if (!readOnly) setEditing(typeof preset === 'object' ? preset : {}); }); // "Add test case" on the dashboard, or a test case suggested by a bug
  const changed = useLoad(`${base}/testcases?recheck=1&pageSize=1`);
  const formProject = editing?.id ? project.id : target.id;
  const shared = useLoad(`/projects/${formProject}/shared-steps`);
  const formFields = useCustomFields(formProject, 'CASE');
  const ownFilters = customFilters(useCustomFields(project.id, 'CASE'));
  const [sharing, setSharing] = useState(false);
  const suites = suiteOptions(detail.data?.suites);
  const targetSuites = suiteOptions((editing?.id ? detail : targetDetail).data?.suites);
  const [picked, setPicked] = useState([]);
  const runs = useLoad(`${base}/runs?state=OPEN`);
  const canPick = !readOnly && !query.archived;

  const act = async (fn, message) => {
    try { await fn(); await list.reload(); projects.reload(); detail.reload(); changed.reload(); if (message) toast(message); return true; }
    catch (err) { toast(err.message, 'error'); return false; }
  };

  const warn = (tc) => tc.warnings?.forEach((text) => toast(`Please check: ${text}.`, 'warn'));

  const save = async (e) => {
    const body = readCustom(formData(e), formFields);
    Object.assign(body, readSteps(body.steps), { dataTable: readTable(body.dataTable) });
    if (editing.id) {
      let changed;
      if (await act(async () => { changed = await api(`${base}/testcases/${editing.id}`, { method: 'PATCH', body }); }, 'Test case saved')) { warn(changed); setEditing(null); }
      return;
    }
    // A new test case goes to the project chosen in the form; suites and requirement IDs are checked against that project.
    let created;
    if (await act(async () => { created = await api(`/projects/${target.id}/testcases`, { method: 'POST', body }); })) {
      toast(target.id === project.id ? `Test case ${created.code} saved` : `Test case ${created.code} saved in ${target.key}. Switch to ${target.key} at the top to see it.`);
      warn(created);
      if (editing.fromBug && target.id === project.id) await act(() => api(`${base}/bugs/${editing.fromBug}`, { method: 'PATCH', body: { testCaseId: created.id } }), `Linked to ${editing.fromBug}`);
      setEditing(null);
    }
  };

  const bulk = async (body, message) => { if (await act(() => api(`${base}/testcases/bulk`, { method: 'POST', body: { ids: picked, ...body } }), message)) { setPicked([]); detail.reload(); } };
  const review = async (body) => {
    let result;
    if (await act(async () => { result = await api(`${base}/testcases/bulk-review`, { method: 'POST', body: { ids: picked, ...body } }); })) {
      toast(`${result.done} test case${result.done === 1 ? '' : 's'} ${body.action === 'APPROVE' ? 'approved' : 'sent for review'}${result.skipped.length ? `. ${result.skipped[0]}${result.skipped.length > 1 ? `, and ${result.skipped.length - 1} more were left out` : ''}` : ''}`, result.done ? 'success' : 'error');
      setPicked([]);
    }
  };
  const addToRun = async (id) => {
    if (id === 'new') return navigate('/test-runs', { state: { create: { ids: picked } } });
    let added;
    if (await act(async () => { ({ added } = await api(`${base}/runs/${id}/items`, { method: 'POST', body: { ids: picked } })); })) {
      toast(added === picked.length ? `${added} test cases added to the run` : `${added} added. ${picked.length - added} were already in the run.`);
      setPicked([]);
    }
    return undefined;
  };
  const archive = async (tc) => (await confirm(`Archive ${tc.code}? It leaves the list, and its results and links are kept. You can restore it at any time.`, 'Archive'))
    && act(() => api(`${base}/testcases/${tc.id}`, { method: 'DELETE' }), `${tc.code} archived`);
  const restore = (tc) => act(() => api(`${base}/testcases/${tc.id}/restore`, { method: 'POST' }), `${tc.code} restored`);
  const deleteForGood = async (tc) => (await confirm(`Delete ${tc.code} and all its results for good? This cannot be undone.`, 'Delete for good'))
    && act(() => api(`${base}/testcases/${tc.id}?permanent=1`, { method: 'DELETE' }), `${tc.code} deleted for good`);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Test Cases</ModuleTitle>
        <a className="btn" href={`/api${base}/testcases/export?${params}`} download>Export CSV</a>
        <button className="btn" onClick={() => setSharing(true)}>Shared steps</button>
        {!readOnly && <button className="btn" onClick={() => setImporting(true)}>Import Excel or CSV</button>}
        {!readOnly && <button className="btn-primary" onClick={() => setEditing({})}>New test case</button>}
      </div>
      <FilterBar columns="sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]" active={['status', 'priority', 'type', 'suiteId', 'review', 'custom'].filter((k) => query[k]).length}
        search={<input className="input" placeholder="Search title, ID, module" aria-label="Search" value={query.search} onChange={(e) => set({ search: e.target.value })} />}>
        {[['status', 'status', all('All statuses', STATUSES)], ['priority', 'priority', all('All priorities', PRIORITIES.map((p) => ({ value: p, label: p })))],
          ...(project.reviewCases ? [['review', 'review', all('Any review', Object.entries(REVIEW).map(([value, [text]]) => ({ value, label: text })))]] : []),
          ...(ownFilters.length ? [['custom', 'your own fields', all('All own fields', ownFilters)]] : []),
          ['type', 'type', all('All types', TYPES)], ['suiteId', 'suite', all('All suites', [...suites, { value: 'none', label: 'Not in a suite' }])]].map(([name, text, options]) => (
          <select key={name} className="input" aria-label={`Filter by ${text}`} value={query[name]} onChange={(e) => set({ [name]: e.target.value })}>
            {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? label(o)}</option>)}
          </select>
        ))}
        <select className="input" aria-label="Sort by" value={`${query.sort}:${query.order}`} onChange={(e) => { const [sort, order] = e.target.value.split(':'); set({ sort, order }); }}>
          <option value="createdAt:desc">Newest first</option><option value="createdAt:asc">Oldest first</option>
          <option value="priority:asc">Priority</option><option value="status:asc">Status</option><option value="title:asc">Title A–Z</option>
        </select>
      </FilterBar>
      {(changed.data?.total > 0 || query.recheck) && (
        <div className="callout tone-warn flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto">{changed.data?.total ? <><b>{changed.data.total} test case{changed.data.total === 1 ? '' : 's'} to check again.</b> A linked requirement has new wording.</> : 'Every test case was checked after its requirement changed.'}</span>
          <button className="btn btn-sm" onClick={() => set({ recheck: query.recheck ? '' : '1' })}>{query.recheck ? 'Show all test cases' : 'Show them'}</button></div>
      )}
      <label className="flex w-fit items-center gap-2 text-sm"><input type="checkbox" checked={!!query.archived} onChange={(e) => set({ archived: e.target.checked ? '1' : '' })} />Show archived test cases</label>
      <div className="grid items-start gap-4 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <Suites base={base} projectId={project.id} suites={detail.data?.suites} total={project._count?.testCases ?? 0} value={query.suiteId} readOnly={readOnly} onChange={(suiteId) => set({ suiteId })} onSaved={() => { detail.reload(); targetDetail.reload(); list.reload(); }} />
      <div className="min-w-0 space-y-4">
      {canPick && <BulkBar count={picked.length} onClear={() => setPicked([])}>
        <BulkSelect label="Run…" options={[{ value: 'new', label: 'In a new test run' }, ...(runs.data?.map((r) => ({ value: r.id, label: `Add to ${r.code} ${r.name}` })) || [])]} onChoose={addToRun} />
        <BulkSelect label="Move to suite…" options={[{ value: 'none', label: 'No suite' }, ...suites]} onChoose={(v) => bulk({ suiteId: v === 'none' ? null : v }, 'Moved')} />
        <BulkSelect label="Priority…" options={PRIORITIES.map((p) => ({ value: p, label: p }))} onChoose={(priority) => bulk({ priority }, 'Priority changed')} />
        <BulkSelect label="Type…" options={TYPES.map((t) => ({ value: t, label: label(t) }))} onChoose={(type) => bulk({ type }, 'Type changed')} />
        {project.reviewCases && <BulkSelect label="Review…" options={[{ value: 'APPROVE', label: 'Approve' }, ...reviewers(detail.data?.members, user).map((m) => ({ value: m.id, label: `Ask ${m.name}` }))]} onChoose={(v) => review(v === 'APPROVE' ? { action: 'APPROVE' } : { action: 'REQUEST', reviewerId: v })} />}
        <button className="btn btn-sm" onClick={async () => (await confirm(`Archive ${picked.length} test cases? Their results are kept and you can restore them.`, 'Archive')) && bulk({ archive: true }, 'Archived')}>Archive</button>
      </BulkBar>}
      <Async state={list} isEmpty={(d) => !d.total} empty={query.archived ? 'Nothing is archived.' : 'No test cases match.'}>{(d) => (
        <>
          <div className="card overflow-x-auto !p-0">
            <table className="stack w-full">
              <thead><tr>{canPick && <th className="th w-8"><input type="checkbox" aria-label="Select all on this page" checked={d.items.every((t) => picked.includes(t.id))} onChange={() => setPicked(pickAll(picked, d.items.map((t) => t.id)))} /></th>}{['ID', 'Title', 'Type', 'Priority', 'Status', 'Actions'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((tc) => (
                <tr key={tc.id}>
                  {canPick && <td className="td"><input type="checkbox" aria-label={`Select ${tc.code}`} checked={picked.includes(tc.id)} onChange={() => setPicked(pickOne(picked, tc.id))} /></td>}
                  <td className="td whitespace-nowrap font-mono text-xs">{tc.code}</td>
                  <td className="td main"><button className="link text-left" onClick={() => openCase(tc.code)}>{tc.title}</button><span className="block text-xs text-2">{tc.module}</span>{tc.recheck && <span className="tag tone-warn mt-1">Check again</span>}</td>
                  <td className="td" data-label="Type">{label(tc.type)}</td>
                  <td className="td"><Badge value={tc.priority} /></td>
                  <td className="td"><Badge value={tc.status} />{project.reviewCases && <span className="mt-1 block"><ReviewTag state={tc.reviewState} /></span>}</td>
                  <td className="td actions">
                    {query.archived && !readOnly ? (
                      <div className="flex gap-1">
                        <button className="btn btn-sm" onClick={() => restore(tc)}>Restore</button>
                        {owner && <button className="btn-danger btn-sm" onClick={() => deleteForGood(tc)}>Delete for good</button>}
                      </div>
                    ) : !readOnly ? (
                      <div className="flex gap-1">
                        <button className="btn-soft btn-sm" onClick={() => openCase(tc.code)}>Run</button>
                        <RowMenu label={tc.code} items={[
                          { label: 'Edit', icon: Pencil, onClick: () => setEditing(tc) },
                          { label: 'Copy', icon: Copy, onClick: () => act(() => api(`${base}/testcases/${tc.id}/duplicate`, { method: 'POST' }), 'Duplicated') },
                          { label: 'Archive', icon: Archive, danger: true, onClick: () => archive(tc) },
                        ]} />
                      </div>
                    ) : <button className="btn btn-sm" onClick={() => openCase(tc.code)}>View</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pager data={d} onPage={(page) => set({ page })} />
        </>
      )}</Async>
      </div>
      </div>

      {editing && (
        <Modal title={editing.id ? `Edit ${editing.code}` : 'New test case'} draft={`test-case-${editing.id || `new-${project.id}${editing.fromBug || editing.requirementRef || ''}`}`} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm sm:col-span-2">
              <span className="label-text mb-1 block">Project</span>
              {editing.id ? <p className="input !w-auto surface-2" aria-label="Project">{project.key} — {project.name}</p> : (
                <select className="input" aria-label="Project" value={target.id} onChange={(e) => setTargetId(e.target.value)}>
                  {(projects.data || [project]).filter((p) => p.id === project.id || p.status !== 'ARCHIVED').map((p) => <option key={p.id} value={p.id}>{p.key} — {p.name}</option>)}
                </select>
              )}
              <span className="mt-1 block text-xs text-2">The test case, its ID ({(editing.id ? project : target).key}-TC-…), suite and requirement link all belong to this project only.</span>
            </label>
            <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} defaultValue={editing.title} /></div>
            <Field name="module" label="Module" defaultValue={editing.module} />
            <Field name="requirementRef" label="Requirement ID" defaultValue={editing.requirementRef} />
            <Field name="type" label="Test type" options={TYPES} defaultValue={editing.type || 'FUNCTIONAL'} />
            <Field name="priority" label="Priority" options={PRIORITIES.map((p) => ({ value: p, label: p }))} defaultValue={editing.priority || 'P2'} />
            <Field key={target.id} name="suiteId" label="Suite" options={all('No suite', targetSuites)} defaultValue={editing.suiteId || (!editing.id && target.id === project.id && query.suiteId !== 'none' && query.suiteId) || ''} />
            <Field name="testData" label="Test data" defaultValue={editing.testData} />
            <Field name="description" label="Description" as="textarea" defaultValue={editing.description} />
            <Field name="preconditions" label="Preconditions" as="textarea" defaultValue={editing.preconditions} />
            <StepsEditor steps={editing.steps} expected={editing.stepExpected} shared={shared.data || []} />
            <DataTable value={editing.dataTable} />
            <CustomInputs key={`fields-${formProject}`} fields={formFields} values={editing.custom} />
            <div className="sm:col-span-2"><Field name="expectedResult" label="Expected result" as="textarea" required defaultValue={editing.expectedResult} /></div>
            <div className="text-right sm:col-span-2"><button className="btn-primary">Save test case</button></div>
          </form>
        </Modal>
      )}
      {sharing && <SharedSteps base={base} readOnly={readOnly} onClose={() => { setSharing(false); shared.reload(); list.reload(); }} />}
      {importing && <ImportCases base={base} onClose={() => setImporting(false)} onDone={() => { setImporting(false); list.reload(); }} />}
      {running && <ExecuteCase key={running} caseId={running} onClose={() => { openCase(null); list.reload(); changed.reload(); }} />}
    </>
  );
}
