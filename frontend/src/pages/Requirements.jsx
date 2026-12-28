import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api, label } from '../lib/api.js';
import { Async, Badge, Field, Modal, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const STATUSES = ['DRAFT', 'REVIEW', 'APPROVED', 'IMPLEMENTED', 'OBSOLETE'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'].map((p) => ({ value: p, label: p }));
export const COVERAGE = {
  UNCOVERED: { text: 'Uncovered', cls: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' },
  NOT_RUN: { text: 'Not run', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  IN_PROGRESS: { text: 'In progress', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  PASSING: { text: 'Passing', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  FAILING: { text: 'Failing', cls: 'bg-red-600 text-white' },
  BLOCKED: { text: 'Blocked', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
};
export const CoverageBadge = ({ value }) => <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${COVERAGE[value].cls}`}>{COVERAGE[value].text}</span>;

export default function Requirements() {
  const { project, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const base = `/projects/${project.id}/requirements`;
  const [tab, setTab] = useState('list');
  const [query, setQuery] = useState({ search: '', status: '', priority: '' });
  const list = useLoad(`${base}?${new URLSearchParams(Object.entries(query).filter(([, v]) => v))}`);
  const rtm = useLoad(`${base}/rtm`);
  const [editing, setEditing] = useState(null);
  const [linking, setLinking] = useState(null);
  const reload = () => { list.reload(); rtm.reload(); };

  const act = async (fn, message) => {
    try { await fn(); reload(); if (message) toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const save = async (e) => {
    const body = formData(e);
    if (await act(() => api(editing.id ? `${base}/${editing.id}` : base, { method: editing.id ? 'PATCH' : 'POST', body }), 'Requirement saved')) setEditing(null);
  };
  const importCsv = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (file) await act(async () => toast(`Imported ${(await api(`${base}/import`, { method: 'POST', body: { csv: await file.text() } })).imported} requirements`));
  };
  const generate = (r) => navigate('/ai-assistant', { state: { mode: 'testcases', requirement: { id: r.id, code: r.code },
    prefill: `Requirement ${r.code}: ${r.title}${r.description ? `\n\n${r.description}` : ''}${r.acceptanceCriteria ? `\n\nAcceptance criteria:\n${r.acceptanceCriteria}` : ''}` } });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Requirements</ModuleTitle>
        <a className="btn" href={`/api${base}/rtm/export`} download>Export matrix CSV</a>
        {!readOnly && <label className="btn cursor-pointer">Import CSV<input type="file" accept=".csv" className="sr-only" onChange={importCsv} /></label>}
        {!readOnly && <button className="btn-primary" onClick={() => setEditing({})}>New requirement</button>}
      </div>

      <Async state={rtm}>{({ summary }) => (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[['Requirements', summary.total], ['Covered', summary.covered], ['Uncovered', summary.uncovered],
            ['Coverage', `${summary.coveragePercent}%`], ['Passing', `${summary.passingPercent}%`]].map(([name, value]) => (
            <div key={name} className="card" data-testid={`req-stat-${name}`}><p className="text-xs text-slate-500">{name}</p><p className="text-2xl font-bold">{value}</p></div>
          ))}
        </div>
      )}</Async>

      <div className="flex gap-1" role="tablist">
        {[['list', 'Requirements'], ['rtm', 'Traceability matrix']].map(([id, text]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'btn-primary' : 'btn'} onClick={() => setTab(id)}>{text}</button>
        ))}
      </div>

      {tab === 'list' && <>
        <div className="grid gap-2 sm:grid-cols-3">
          <input className="input" placeholder="Search ID, title, module" aria-label="Search requirements" value={query.search} onChange={(e) => setQuery({ ...query, search: e.target.value })} />
          <select className="input" aria-label="Filter by status" value={query.status} onChange={(e) => setQuery({ ...query, status: e.target.value })}>
            <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          <select className="input" aria-label="Filter by priority" value={query.priority} onChange={(e) => setQuery({ ...query, priority: e.target.value })}>
            <option value="">All priorities</option>{PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        <Async state={list} isEmpty={(d) => !d.length} empty="No requirements yet. Add one, or import a CSV with columns title, description, acceptanceCriteria, module, priority, status.">{(items) => (
          <div className="card overflow-x-auto !p-0">
            <table className="w-full">
              <thead><tr>{['ID', 'Requirement', 'Priority', 'Status', 'Tests', 'Coverage', 'Actions'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{items.map((r) => (
                <tr key={r.id}>
                  <td className="td whitespace-nowrap font-mono text-xs">{r.code}</td>
                  <td className="td">{r.title}{r.module && <span className="block text-xs text-slate-500">{r.module}</span>}</td>
                  <td className="td"><Badge value={r.priority} /></td>
                  <td className="td">{label(r.status)}</td>
                  <td className="td">{r.testCases.length}</td>
                  <td className="td"><CoverageBadge value={r.coverage} /></td>
                  <td className="td">{!readOnly && (
                    <div className="flex gap-1 whitespace-nowrap">
                      <button className="btn" onClick={() => setLinking(r)}>Link tests</button>
                      <button className="btn" onClick={() => generate(r)} title="Generate test cases for this requirement with AI"><Sparkles size={14} />AI tests</button>
                      <button className="btn" onClick={() => setEditing(r)}>Edit</button>
                      <button className="btn-danger" onClick={async () => (await confirm(`Delete ${r.code}? Linked test cases are kept.`)) && act(() => api(`${base}/${r.id}`, { method: 'DELETE' }), 'Requirement deleted')}>Delete</button>
                    </div>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}</Async>
      </>}

      {tab === 'rtm' && <Async state={rtm} isEmpty={(d) => !d.rows.length} empty="Add requirements to see the traceability matrix.">{({ rows }) => (
        <div className="card overflow-x-auto !p-0" data-testid="rtm">
          <table className="w-full">
            <thead><tr>{['Requirement', 'Priority', 'Status', 'Linked test cases (latest result)', 'Coverage'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className={r.status === 'OBSOLETE' ? 'opacity-50' : ''}>
                <td className="td"><span className="font-mono text-xs">{r.code}</span><span className="block">{r.title}</span></td>
                <td className="td"><Badge value={r.priority} /></td>
                <td className="td">{label(r.status)}</td>
                <td className="td">{r.testCases.length === 0 ? <span className="text-xs text-red-600">No test cases</span> : (
                  <div className="flex flex-wrap gap-1">{r.testCases.map((t) => (
                    <span key={t.id} title={t.title} className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-xs dark:border-slate-700">
                      <span className="font-mono">{t.code}</span><Badge value={t.status} />
                    </span>
                  ))}</div>
                )}</td>
                <td className="td"><CoverageBadge value={r.coverage} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}</Async>}

      {editing && (
        <Modal title={editing.id ? `Edit ${editing.code}` : 'New requirement'} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} defaultValue={editing.title} /></div>
            <Field name="module" label="Module" defaultValue={editing.module} />
            <Field name="priority" label="Priority" options={PRIORITIES} defaultValue={editing.priority || 'P2'} />
            <Field name="status" label="Status" options={STATUSES} defaultValue={editing.status || 'DRAFT'} />
            <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" defaultValue={editing.description} /></div>
            <div className="sm:col-span-2"><Field name="acceptanceCriteria" label="Acceptance criteria (one per line)" as="textarea" defaultValue={editing.acceptanceCriteria} /></div>
            <div className="text-right sm:col-span-2"><button className="btn-primary">Save requirement</button></div>
          </form>
        </Modal>
      )}
      {linking && <LinkTests base={base} requirement={linking} projectId={project.id} onClose={() => setLinking(null)} onSaved={() => { setLinking(null); reload(); }} />}
    </>
  );
}

function LinkTests({ base, requirement, projectId, onClose, onSaved }) {
  const { toast } = useUi();
  const cases = useLoad(`/projects/${projectId}/testcases?pageSize=100&sort=code&order=asc`);
  const [chosen, setChosen] = useState(() => new Set(requirement.testCases.map((t) => t.id)));
  const [search, setSearch] = useState('');
  const visible = useMemo(() => (cases.data?.items || []).filter((t) => `${t.code} ${t.title}`.toLowerCase().includes(search.toLowerCase())), [cases.data, search]);
  const toggle = (id) => setChosen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const save = async () => {
    try { await api(`${base}/${requirement.id}/test-cases`, { method: 'PUT', body: { testCaseIds: [...chosen] } }); toast('Links updated'); onSaved(); }
    catch (err) { toast(err.message, 'error'); }
  };
  return (
    <Modal title={`Link test cases to ${requirement.code}`} onClose={onClose}>
      <p className="mb-2 text-sm text-slate-500">{requirement.title}</p>
      <input className="input mb-2" placeholder="Search test cases" aria-label="Search test cases" value={search} onChange={(e) => setSearch(e.target.value)} />
      <Async state={cases} isEmpty={(d) => !d.items.length} empty="This project has no test cases yet.">{(d) => (
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {visible.map((t) => (
            <label key={t.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
              <input type="checkbox" checked={chosen.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Link ${t.code}`} />
              <span className="font-mono text-xs">{t.code}</span><span className="flex-1">{t.title}</span><Badge value={t.status} />
            </label>
          ))}
          {d.total > d.items.length && <p className="text-xs text-slate-500">Showing the first {d.items.length} of {d.total}. Search to narrow down.</p>}
        </div>
      )}</Async>
      <div className="mt-3 flex items-center justify-between"><span className="text-sm">{chosen.size} selected</span><button className="btn-primary" onClick={save}>Save links</button></div>
    </Modal>
  );
}
