import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useOpenOnArrival } from '../lib/arrival.js';
import { api, label } from '../lib/api.js';
import { Async, Badge, Field, FilterBar, Modal, Pager, RowMenu, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const TYPES = ['FUNCTIONAL', 'POSITIVE', 'NEGATIVE', 'BOUNDARY', 'EDGE', 'REGRESSION', 'SMOKE', 'SANITY', 'UI'];
const STATUSES = ['NOT_RUN', 'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const all = (text, list) => [{ value: '', label: text }, ...list];

export default function TestCases() {
  const { project, projects, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}`;
  const [targetId, setTargetId] = useState(project.id); // project a NEW test case is created in
  const target = projects.data?.find((p) => p.id === targetId) || project;
  const targetDetail = useLoad(`/projects/${target.id}`);
  const [query, setQuery] = useState({ search: '', status: '', priority: '', type: '', suiteId: '', sort: 'createdAt', order: 'desc', page: 1 });
  const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
  const list = useLoad(`${base}/testcases?${params}`);
  const detail = useLoad(base);
  const [editing, setEditing] = useState(null);
  const [running, setRunning] = useState(null);
  useOpenOnArrival('create', () => { if (!readOnly) setEditing({}); }); // "Add test case" on the dashboard
  const set = (patch) => setQuery((q) => ({ ...q, page: 1, ...patch }));
  const suites = detail.data?.suites.map((s) => ({ value: s.id, label: s.name })) || [];
  const targetSuites = (editing?.id ? detail : targetDetail).data?.suites.map((s) => ({ value: s.id, label: s.name })) || [];

  const act = async (fn, message) => {
    try { await fn(); await list.reload(); if (message) toast(message); return true; }
    catch (err) { toast(err.message, 'error'); return false; }
  };

  const save = async (e) => {
    const body = formData(e);
    body.steps = body.steps.split('\n').map((s) => s.trim()).filter(Boolean);
    if (editing.id) {
      if (await act(() => api(`${base}/testcases/${editing.id}`, { method: 'PATCH', body }), 'Test case saved')) setEditing(null);
      return;
    }
    // A new test case goes to the project chosen in the form; suites and requirement IDs are checked against that project.
    let created;
    if (await act(async () => { created = await api(`/projects/${target.id}/testcases`, { method: 'POST', body }); })) {
      toast(target.id === project.id ? `Test case ${created.code} saved` : `Test case ${created.code} saved in ${target.key}. Switch to ${target.key} at the top to see it.`);
      setEditing(null);
    }
  };

  const importCsv = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const csv = await file.text();
    await act(async () => toast(`Imported ${(await api(`${base}/testcases/import`, { method: 'POST', body: { csv } })).imported} test cases`));
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Test Cases</ModuleTitle>
        <a className="btn" href={`/api${base}/testcases/export?${params}`} download>Export CSV</a>
        {!readOnly && <label className="btn cursor-pointer">Import CSV<input type="file" accept=".csv" className="sr-only" onChange={importCsv} /></label>}
        {!readOnly && <button className="btn-primary" onClick={() => setEditing({})}>New test case</button>}
      </div>
      <FilterBar columns="sm:grid-cols-3 lg:grid-cols-6" active={['status', 'priority', 'type', 'suiteId'].filter((k) => query[k]).length}
        search={<input className="input" placeholder="Search title, ID, module" aria-label="Search" value={query.search} onChange={(e) => set({ search: e.target.value })} />}>
        {[['status', 'status', all('All statuses', STATUSES)], ['priority', 'priority', all('All priorities', PRIORITIES.map((p) => ({ value: p, label: p })))],
          ['type', 'type', all('All types', TYPES)], ['suiteId', 'suite', all('All suites', suites)]].map(([name, text, options]) => (
          <select key={name} className="input" aria-label={`Filter by ${text}`} value={query[name]} onChange={(e) => set({ [name]: e.target.value })}>
            {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? label(o)}</option>)}
          </select>
        ))}
        <select className="input" aria-label="Sort by" value={`${query.sort}:${query.order}`} onChange={(e) => { const [sort, order] = e.target.value.split(':'); set({ sort, order }); }}>
          <option value="createdAt:desc">Newest first</option><option value="createdAt:asc">Oldest first</option>
          <option value="priority:asc">Priority</option><option value="status:asc">Status</option><option value="title:asc">Title A–Z</option>
        </select>
      </FilterBar>
      <Async state={list} isEmpty={(d) => !d.total} empty="No test cases match.">{(d) => (
        <>
          <div className="card overflow-x-auto !p-0">
            <table className="stack w-full">
              <thead><tr>{['ID', 'Title', 'Type', 'Priority', 'Status', 'Actions'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((tc) => (
                <tr key={tc.id}>
                  <td className="td whitespace-nowrap font-mono text-xs">{tc.code}</td>
                  <td className="td main">{tc.title}<span className="block text-xs text-2">{tc.module}</span></td>
                  <td className="td" data-label="Type">{label(tc.type)}</td>
                  <td className="td"><Badge value={tc.priority} /></td>
                  <td className="td"><Badge value={tc.status} /></td>
                  <td className="td actions">
                    {!readOnly ? (
                      <div className="flex gap-1">
                        <button className="btn-soft btn-sm" onClick={() => setRunning(tc.id)}>Run</button>
                        <RowMenu label={tc.code} items={[
                          { label: 'Edit', icon: Pencil, onClick: () => setEditing(tc) },
                          { label: 'Copy', icon: Copy, onClick: () => act(() => api(`${base}/testcases/${tc.id}/duplicate`, { method: 'POST' }), 'Duplicated') },
                          { label: 'Delete', icon: Trash2, danger: true, onClick: async () => (await confirm(`Delete ${tc.code}?`)) && act(() => api(`${base}/testcases/${tc.id}`, { method: 'DELETE' }), 'Deleted') },
                        ]} />
                      </div>
                    ) : <button className="btn btn-sm" onClick={() => setRunning(tc.id)}>View</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pager data={d} onPage={(page) => setQuery({ ...query, page })} />
        </>
      )}</Async>

      {editing && (
        <Modal title={editing.id ? `Edit ${editing.code}` : 'New test case'} onClose={() => setEditing(null)}>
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
            <Field key={target.id} name="suiteId" label="Suite" options={all('No suite', targetSuites)} defaultValue={editing.suiteId || ''} />
            <Field name="testData" label="Test data" defaultValue={editing.testData} />
            <Field name="description" label="Description" as="textarea" defaultValue={editing.description} />
            <Field name="preconditions" label="Preconditions" as="textarea" defaultValue={editing.preconditions} />
            <Field name="steps" label="Test steps (one per line)" as="textarea" defaultValue={editing.steps?.join('\n')} />
            <Field name="expectedResult" label="Expected result" as="textarea" required defaultValue={editing.expectedResult} />
            <div className="text-right sm:col-span-2"><button className="btn-primary">Save test case</button></div>
          </form>
        </Modal>
      )}
      {running && <Execute base={base} id={running} readOnly={readOnly} onClose={() => { setRunning(null); list.reload(); }} />}
    </>
  );
}

function Execute({ base, id, onClose, readOnly }) {
  const state = useLoad(`${base}/testcases/${id}`);
  const { toast } = useUi();
  const navigate = useNavigate();
  const [steps, setSteps] = useState({});
  const [actual, setActual] = useState('');
  const [failed, setFailed] = useState(false);

  const record = async (tc, status) => {
    try {
      await api(`${base}/testcases/${id}/execute`, { method: 'POST', body: { status, actualResult: actual, stepResults: tc.steps.map((_, i) => steps[i] || 'NOT_RUN') } });
      toast(`Recorded as ${label(status)}`);
      if (status === 'FAILED') { setFailed(true); state.reload(); } else onClose();
    } catch (err) { toast(err.message, 'error'); }
  };

  const reportBug = (tc) => navigate('/bugs', { state: { draft: {
    title: `${tc.code} failed: ${tc.title}`.slice(0, 200), module: tc.module, testCaseId: tc.id,
    steps: tc.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'), expectedResult: tc.expectedResult, actualResult: actual,
  } } });

  return (
    <Modal title="Execute test case" onClose={onClose}>
      <Async state={state}>{(tc) => (
        <div className="space-y-3 text-sm">
          <p className="font-semibold">{tc.code} — {tc.title}</p>
          {tc.preconditions && <p><b>Preconditions:</b> {tc.preconditions}</p>}
          {tc.testData && <p><b>Test data:</b> {tc.testData}</p>}
          {tc.requirements?.length > 0 && <p><b>Requirements:</b> {tc.requirements.map((r) => `${r.code} ${r.title}`).join(', ')}</p>}
          {tc.steps.map((s, i) => (
            <div key={i} className="flex items-center justify-between gap-2"><span>{i + 1}. {s}</span>
              {!readOnly && <select className="input !w-32" aria-label={`Result of step ${i + 1}`} value={steps[i] || 'NOT_RUN'} onChange={(e) => setSteps({ ...steps, [i]: e.target.value })}>
                {STATUSES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
              </select>}</div>
          ))}
          <p><b>Expected:</b> {tc.expectedResult}</p>
          {!readOnly && <>
            <Field name="actual" label="Actual result (required for Failed)" as="textarea" value={actual} onChange={(e) => setActual(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'].map((s) => <button key={s} className={s === 'PASSED' ? 'btn-primary' : 'btn'} onClick={() => record(tc, s)}>Mark {label(s)}</button>)}
              {failed && <button className="btn-danger" onClick={() => reportBug(tc)}>Report bug from this failure</button>}
            </div>
          </>}
          <h3 className="pt-2 font-semibold">Execution history</h3>
          {tc.executions.length === 0 && <p className="text-2">Not executed yet.</p>}
          {tc.executions.map((x) => (
            <p key={x.id} className="flex gap-2"><Badge value={x.status} /><span>{x.executedBy.name} · {new Date(x.executedAt).toLocaleString()} {x.actualResult && `· ${x.actualResult}`}</span></p>
          ))}
        </div>
      )}</Async>
    </Modal>
  );
}
