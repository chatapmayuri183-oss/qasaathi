import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CopyLink from '../components/CopyLink.jsx';
import { useFilters } from '../lib/filters.js';
import { Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useOpenOnArrival } from '../lib/arrival.js';
import { api, label } from '../lib/api.js';
import { Async, Badge, Field, FilterBar, Modal, RowMenu, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const STATUSES = ['DRAFT', 'REVIEW', 'APPROVED', 'IMPLEMENTED', 'OBSOLETE'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'].map((p) => ({ value: p, label: p }));
const RISKS = [{ value: 'HIGH', label: 'High: money, safety or many users' }, { value: 'MEDIUM', label: 'Medium: people can work around it' }, { value: 'LOW', label: 'Low: hardly anyone notices' }];
const RISK_TONE = { HIGH: 'tone-fail', MEDIUM: 'tone-warn', LOW: 'tone-neutral' };
const RiskTag = ({ value }) => <span className={`tag ${RISK_TONE[value]}`}>{label(value)}</span>;
export const COVERAGE = {
  UNCOVERED: { text: 'Uncovered', cls: 'tone-fail' },
  NOT_RUN: { text: 'Not run', cls: 'tone-neutral' },
  IN_PROGRESS: { text: 'In progress', cls: 'tone-info' },
  PASSING: { text: 'Passing', cls: 'tone-pass' },
  FAILING: { text: 'Failing', cls: 'tone-fail' },
  BLOCKED: { text: 'Blocked', cls: 'tone-warn' },
};
export const CoverageBadge = ({ value }) => <span className={`tag ${COVERAGE[value].cls}`}>{COVERAGE[value].text}</span>;

export default function Requirements() {
  const { project, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const base = `/projects/${project.id}/requirements`;
  const [tab, setTab] = useState('list');
  useOpenOnArrival('tab', (t) => { if (['rtm', 'first'].includes(t)) setTab(t); }); // links on the dashboard
  const { code } = useParams(); // /requirements/SHOP-REQ-001 opens that requirement
  const openOne = (c) => navigate({ pathname: `/requirements${c ? `/${c}` : ''}`, search: window.location.search });
  const [query, set, search] = useFilters({ search: '', status: '', priority: '', risk: '' });
  const list = useLoad(`${base}?${search}`);
  const rtm = useLoad(`${base}/rtm`);
  const first = useLoad(`${base}/test-first`);
  const [editing, setEditing] = useState(null);
  useOpenOnArrival('create', () => { if (!readOnly) setEditing({}); }); // "Add" on the project page
  const [linking, setLinking] = useState(null);
  const reload = () => { list.reload(); rtm.reload(); first.reload(); };

  const act = async (fn, message) => {
    try { await fn(); reload(); if (message) toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const save = async (e) => {
    const body = formData(e);
    let saved;
    if (await act(async () => { saved = await api(editing.id ? `${base}/${editing.id}` : base, { method: editing.id ? 'PATCH' : 'POST', body }); }, 'Requirement saved')) {
      setEditing(null);
      if (saved.recheck) toast(`The wording changed, so ${saved.recheck} test case${saved.recheck === 1 ? ' is' : 's are'} marked “Check again”.`, 'warn');
    }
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
            <div key={name} className="card" data-testid={`req-stat-${name}`}><p className="label-text">{name}</p><p className="kpi mt-1">{value}</p></div>
          ))}
        </div>
      )}</Async>

      <div className="seg-group" role="tablist">
        {[['list', 'Requirements'], ['rtm', 'Traceability matrix'], ['first', 'Test first']].map(([id, text]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'seg-on' : 'seg'} onClick={() => setTab(id)}>{text}</button>
        ))}
      </div>

      {tab === 'list' && <>
        <FilterBar active={['status', 'priority', 'risk'].filter((k) => query[k]).length}
          search={<input className="input" placeholder="Search ID, title, module" aria-label="Search requirements" value={query.search} onChange={(e) => set({ search: e.target.value })} />}>
          <select className="input" aria-label="Filter by status" value={query.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          <select className="input" aria-label="Filter by priority" value={query.priority} onChange={(e) => set({ priority: e.target.value })}>
            <option value="">All priorities</option>{PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select className="input" aria-label="Filter by business risk" value={query.risk} onChange={(e) => set({ risk: e.target.value })}>
            <option value="">Any business risk</option>{RISKS.map((r) => <option key={r.value} value={r.value}>{label(r.value)} risk</option>)}
          </select>
        </FilterBar>
        <Async state={list} isEmpty={(d) => !d.length} empty="No requirements yet. Add one, or import a CSV with columns title, description, acceptanceCriteria, module, priority, risk, status.">{(items) => (
          <div className="card overflow-x-auto !p-0">
            <table className="stack w-full">
              <thead><tr>{['ID', 'Requirement', 'Priority', 'Risk', 'Status', 'Tests', 'Coverage', 'Actions'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{items.map((r) => (
                <tr key={r.id}>
                  <td className="td whitespace-nowrap font-mono text-xs">{r.code}</td>
                  <td className="td main"><button className="link text-left" onClick={() => openOne(r.code)}>{r.title}</button>{r.module && <span className="block text-xs text-2">{r.module}</span>}</td>
                  <td className="td"><Badge value={r.priority} /></td>
                  <td className="td" data-label="Risk"><RiskTag value={r.risk} /></td>
                  <td className="td">{label(r.status)}</td>
                  <td className="td" data-label="Tests">{r.testCases.length}</td>
                  <td className="td"><CoverageBadge value={r.coverage} /></td>
                  <td className="td actions">{!readOnly && (
                    <div className="flex gap-1 whitespace-nowrap">
                      <button className="btn-soft btn-sm" onClick={() => setLinking(r)}>Link tests</button>
                      <RowMenu label={r.code} items={[
                        { label: 'Write tests with AI', icon: Sparkles, onClick: () => generate(r) },
                        { label: 'Edit', icon: Pencil, onClick: () => setEditing(r) },
                        { label: 'Delete', icon: Trash2, danger: true, onClick: async () => (await confirm(`Delete ${r.code}? Linked test cases are kept.`)) && act(() => api(`${base}/${r.id}`, { method: 'DELETE' }), 'Requirement deleted') },
                      ]} />
                    </div>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}</Async>
      </>}

      {tab === 'first' && <TestFirst state={first} readOnly={readOnly} onOpen={openOne} />}

      {tab === 'rtm' && <Async state={rtm} isEmpty={(d) => !d.rows.length} empty="Add requirements to see the traceability matrix.">{({ rows }) => (
        <div className="card overflow-x-auto !p-0" data-testid="rtm">
          <table className="w-full">
            <thead><tr>{['Requirement', 'Priority', 'Status', 'Linked test cases (latest result)', 'Coverage'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className={r.status === 'OBSOLETE' ? 'opacity-50' : ''}>
                <td className="td"><span className="font-mono text-xs">{r.code}</span><span className="block">{r.title}</span></td>
                <td className="td"><Badge value={r.priority} /></td>
                <td className="td">{label(r.status)}</td>
                <td className="td">{r.testCases.length === 0 ? <span className="text-xs text-fail">No test cases</span> : (
                  <div className="flex flex-wrap gap-1">{r.testCases.map((t) => (
                    <span key={t.id} title={t.title} className="inline-flex items-center gap-1 rounded border border-theme px-1.5 py-0.5 text-xs">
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
        <Modal title={editing.id ? `Edit ${editing.code}` : 'New requirement'} draft={`requirement-${editing.id || `new-${project.id}`}`} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} defaultValue={editing.title} /></div>
            <Field name="module" label="Module" defaultValue={editing.module} />
            <Field name="priority" label="Priority" options={PRIORITIES} defaultValue={editing.priority || 'P2'} />
            <Field name="status" label="Status" options={STATUSES} defaultValue={editing.status || 'DRAFT'} />
            <Field name="risk" label="Business risk: what happens if this breaks?" options={RISKS} defaultValue={editing.risk || 'MEDIUM'} />
            <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" defaultValue={editing.description} /></div>
            <div className="sm:col-span-2"><Field name="acceptanceCriteria" label="Acceptance criteria (one per line)" as="textarea" defaultValue={editing.acceptanceCriteria} /></div>
            <div className="text-right sm:col-span-2"><button className="btn-primary">Save requirement</button></div>
          </form>
        </Modal>
      )}
      {code && <RequirementDetail key={code} path={`${base}/${code}`} readOnly={readOnly} onClose={() => openOne(null)} onEdit={(r) => { openOne(null); setEditing(r); }} />}
      {linking && <LinkTests base={base} requirement={linking} projectId={project.id} onClose={() => setLinking(null)} onSaved={() => { setLinking(null); reload(); }} />}
    </>
  );
}

const FIRST_SHOWN = 50;

/** Risk-based testing: the business risk a person chose, together with what the results say is still open. */
function TestFirst({ state, readOnly, onOpen }) {
  const navigate = useNavigate();
  const startRun = (items) => navigate('/test-runs', { state: { create: { ids: [...new Set(items.flatMap((r) => r.testCaseIds))], name: 'Highest risk first' } } });
  return (
    <Async state={state}>{({ items, total }) => {
      const high = items.filter((r) => r.risk === 'HIGH');
      const withTests = high.filter((r) => r.testCaseIds.length);
      if (!items.length) return <div className="card text-sm">{total ? 'Nothing is waiting: the tests of every requirement pass.' : 'Add requirements and choose their business risk. This list then shows what to test first.'}</div>;
      return (
        <section className="card space-y-4 !p-5" aria-label="Test first">
          <div className="flex flex-wrap items-start gap-3">
            <div className="mr-auto max-w-3xl"><h2 className="text-base font-semibold">When time is short, start at the top</h2>
              <p className="text-sm text-2">Sorted by business risk and by what is still open: failing, blocked or missing tests, open bugs, and changed wording. {high.length ? `${high.length} of these ${items.length} have a high business risk.` : 'No requirement here has a high business risk. Edit a requirement to set it.'}</p></div>
            {!readOnly && withTests.length > 0 && <button className="btn-primary" onClick={() => startRun(withTests)}>Run the high risk tests</button>}
          </div>
          <ol className="divide-y divide-[var(--border)] text-sm">{items.slice(0, FIRST_SHOWN).map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <span className="w-6 text-right tabular-nums text-2">{i + 1}</span>
              <span className="min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-56"><button className="link text-left" onClick={() => onOpen(r.code)}>{r.title}</button><span className="block text-xs text-2">{r.code} · {r.reasons.join(', ')}</span></span>
              <span className="flex flex-wrap gap-2 pl-9 sm:pl-0"><RiskTag value={r.risk} /><Badge value={r.priority} /><CoverageBadge value={r.coverage} /></span>
            </li>
          ))}</ol>
          {items.length > FIRST_SHOWN && <p className="text-xs text-2">and {items.length - FIRST_SHOWN} more with a lower need</p>}
        </section>
      );
    }}</Async>
  );
}

function RequirementDetail({ path, readOnly, onClose, onEdit }) {
  const state = useLoad(path);
  return (
    <Modal title="Requirement" onClose={onClose}>
      <Async state={state}>{(r) => (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><p className="mr-auto font-semibold">{r.code} — {r.title}</p><CopyLink path={`/requirements/${r.code}`} /></div>
          <div className="flex flex-wrap items-center gap-2"><Badge value={r.priority} /><RiskTag value={r.risk} /><span>{label(r.status)}</span><CoverageBadge value={r.coverage} />{r.module && <span className="text-2">{r.module}</span>}</div>
          {r.document && <p className="text-2">Taken from the document <Link className="link" to="/documents" state={{ view: r.document }}>{r.document.name}</Link></p>}
          {r.description && <div><b>Description</b><p className="whitespace-pre-wrap">{r.description}</p></div>}
          {r.acceptanceCriteria && <div><b>Acceptance criteria</b><p className="whitespace-pre-wrap">{r.acceptanceCriteria}</p></div>}
          <h3 className="font-semibold">Test cases ({r.testCases.length})</h3>
          {r.testCases.length === 0 && <p className="text-2">No test cases are linked yet.</p>}
          {r.testCases.map((t) => <p key={t.id} className="flex flex-wrap items-center gap-2"><Badge value={t.status} /><Link className="link" to={`/test-cases/${t.code}`}>{t.code}</Link>{t.title}{t.recheck && <span className="tag tone-warn">Check again</span>}</p>)}
          {!readOnly && <button className="btn" onClick={() => onEdit(r)}>Edit requirement</button>}
        </div>
      )}</Async>
    </Modal>
  );
}

function LinkTests({ base, requirement, projectId, onClose, onSaved }) {
  const { toast } = useUi();
  const [chosen, setChosen] = useState(() => new Set(requirement.testCases.map((t) => t.id)));
  const [search, setSearch] = useState('');
  // The server searches, so a project with more than 100 test cases can link any of them.
  const cases = useLoad(`/projects/${projectId}/testcases?${new URLSearchParams({ pageSize: 100, sort: 'code', order: 'asc', ...(search.trim() && { search: search.trim() }) })}`);
  const visible = cases.data?.items || [];
  const toggle = (id) => setChosen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const save = async () => {
    try { await api(`${base}/${requirement.id}/test-cases`, { method: 'PUT', body: { testCaseIds: [...chosen] } }); toast('Links updated'); onSaved(); }
    catch (err) { toast(err.message, 'error'); }
  };
  return (
    <Modal title={`Link test cases to ${requirement.code}`} onClose={onClose}>
      <p className="mb-2 text-sm text-2">{requirement.title}</p>
      <input className="input mb-2" placeholder="Search test cases" aria-label="Search test cases" value={search} onChange={(e) => setSearch(e.target.value)} />
      <Async state={cases} isEmpty={(d) => !d.items.length} empty={search ? 'No test cases match.' : 'This project has no test cases yet.'}>{(d) => (
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {visible.map((t) => (
            <label key={t.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-[var(--nav-hover)]">
              <input type="checkbox" checked={chosen.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Link ${t.code}`} />
              <span className="font-mono text-xs">{t.code}</span><span className="flex-1">{t.title}</span><Badge value={t.status} />
            </label>
          ))}
          {d.total > d.items.length && <p className="text-xs text-2">Showing the first {d.items.length} of {d.total}. Search to narrow down.</p>}
        </div>
      )}</Async>
      <div className="mt-3 flex items-center justify-between"><span className="text-sm">{chosen.size} selected</span><button className="btn-primary" onClick={save}>Save links</button></div>
    </Modal>
  );
}
