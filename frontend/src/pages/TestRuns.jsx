import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CalendarClock, Compass, FileUp, ListChecks, ListRestart, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import EnvironmentField from '../components/EnvironmentField.jsx';
import ImportResults from '../components/ImportResults.jsx';
import ExecuteCase from '../components/ExecuteCase.jsx';
import { suiteOptions } from '../components/Suites.jsx';
import { RunProgress } from '../components/RunProgress.jsx';
import { api, label, dateOnly } from '../lib/api.js';
import { useOpenOnArrival } from '../lib/arrival.js';
import { useFilters } from '../lib/filters.js';
import { Async, Badge, Field, FilterBar, Modal, RowMenu, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'];
const TYPES = ['FUNCTIONAL', 'POSITIVE', 'NEGATIVE', 'BOUNDARY', 'EDGE', 'REGRESSION', 'SMOKE', 'SANITY', 'UI'];
const day = (v) => (v ? dateOnly(v) : '');

export default function TestRuns() {
  const { code } = useParams();
  return code ? <RunPage key={code} code={code} /> : <RunList />;
}

function RunList() {
  const { project, readOnly } = useApp();
  const base = `/projects/${project.id}`;
  const navigate = useNavigate();
  const [query, set, search] = useFilters({ state: '', releaseId: '' });
  const runs = useLoad(`${base}/runs?${search}`);
  const releases = useLoad(`${base}/releases`);
  const [creating, setCreating] = useState(null);
  const [importing, setImporting] = useState(false);
  useOpenOnArrival('create', (preset) => { if (!readOnly) setCreating(typeof preset === 'object' ? preset : {}); });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Test Runs</ModuleTitle>
        {!readOnly && <button className="btn" onClick={() => setImporting(true)}>Import automated results</button>}
        {!readOnly && <button className="btn-primary" onClick={() => setCreating({})}>New test run</button>}
      </div>
      <p className="max-w-3xl text-sm text-2">A test run is one round of testing for one build or release. Its results stay on their own, so testing version 2 never overwrites the results of version 1.</p>
      {releases.data?.some((r) => r.status === 'TESTING') && (
        <div className="callout tone-info flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"><b>Is it safe to ship?</b>
          {releases.data.filter((r) => r.status === 'TESTING').slice(0, 6).map((r) => <Link key={r.id} className="link" to={`/releases/${project.key}/${r.id}`}>Release {r.name}</Link>)}</div>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <select className="input" aria-label="Filter by state" value={query.state} onChange={(e) => set({ state: e.target.value })}><option value="">Open and closed runs</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option></select>
        <select className="input" aria-label="Filter by release" value={query.releaseId} onChange={(e) => set({ releaseId: e.target.value })}><option value="">All releases</option>{releases.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
      </div>
      <Async state={runs} isEmpty={(d) => !d.length && (search || readOnly)} empty={search ? 'No test runs match.' : 'No test runs yet.'}>{(list) => (!list.length ? <WaysToTest onRun={() => setCreating({ releaseId: 'new' })} onImport={() => setImporting(true)} /> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map((r) => (
            <article key={r.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><h2 className="text-base font-semibold"><Link className="link" to={`/test-runs/${r.code}`}>{r.name}</Link></h2>
                  <p className="text-xs text-2">{[r.code, r.release && `release ${r.release.name}`, r.build && `build ${r.build}`, r.environment].filter(Boolean).join(' · ')}</p></div>
                <Badge value={r.state} />
              </div>
              <RunProgress counts={r.counts} />
              <p className="text-xs text-2">Started by {r.createdBy.name} on {day(r.createdAt)}{r.closedAt && `, closed on ${day(r.closedAt)}`}</p>
            </article>
          ))}
        </div>
      ))}</Async>
      {creating && <NewRun base={base} releases={releases.data || []} preset={creating} onReleases={releases.reload} onClose={() => setCreating(null)} onDone={(run) => navigate(`/test-runs/${run.code}`)} />}
      {importing && <ImportResults releases={releases.data || []} onClose={() => { setImporting(false); runs.reload(); }} onDone={(run) => (run ? navigate(`/test-runs/${run.code}`) : setImporting(false))} />}
    </>
  );
}

/** The first visit of a project to this page: what a run is for, and the other ways to test. */
function WaysToTest({ onRun, onImport }) {
  const ways = [
    [ListChecks, 'Test a release', 'Choose test cases, give them to your team, and see if the release is safe to ship.', { onClick: onRun }],
    [Compass, 'Explore without test cases', 'Start a timer, write down what you see, and turn a problem into a bug.', { to: '/sessions' }],
    [FileUp, 'Bring automated results', 'Upload the report of your automated tests, or let your build server send it.', { onClick: onImport }],
    [CalendarClock, 'Repeat a run by itself', 'For example a smoke test every weekday morning.', { to: '/schedules' }],
  ];
  return (
    <section className="card !p-5" aria-label="Ways to test">
      <h2 className="text-base font-semibold">No test runs yet. How do you want to test?</h2>
      <p className="mb-4 text-sm text-2">A test case shows only its latest result. A run keeps all results of one build together, so you can compare builds.</p>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{ways.map(([Icon, title, hint, { to, onClick }]) => {
        const inside = <><Icon size={20} className="text-brand" aria-hidden="true" /><span className="mt-2 block text-sm font-semibold text-[color:var(--heading)]">{title}</span><span className="block text-sm text-2">{hint}</span></>;
        return <li key={title} className="flex">{to ? <Link to={to} className="tile card-hover w-full !p-4">{inside}</Link> : <button className="tile card-hover w-full !p-4 text-left" onClick={onClick}>{inside}</button>}</li>;
      })}</ul>
    </section>
  );
}

/** Asks which tests go into the run, and shows how many that is before anything is created. */
function NewRun({ base, releases, preset, onReleases, onClose, onDone }) {
  const { project } = useApp();
  const { toast } = useUi();
  const detail = useLoad(base);
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [mode, setMode] = useState(preset.fromRunId ? 'run' : preset.ids ? 'ids' : 'all');
  const [filter, setFilter] = useState({ suiteId: '', module: '', priorities: [], types: [] });
  const [statuses, setStatuses] = useState(preset.statuses || ['FAILED', 'BLOCKED', 'NOT_RUN']);
  const runs = useLoad(`${base}/runs`);
  const [fromRunId, setFromRunId] = useState(preset.fromRunId || '');
  const [count, setCount] = useState(null);
  const [releaseId, setReleaseId] = useState(preset.releaseId || '');
  const [busy, setBusy] = useState(false);

  const select = useMemo(() => {
    const only = approvedOnly && { approvedOnly: true };
    if (mode === 'filter') return { mode, ...only, priorities: filter.priorities, types: filter.types, ...(filter.suiteId && { suiteId: filter.suiteId }), ...(filter.module.trim() && { module: filter.module.trim() }) };
    if (mode === 'run') return { mode, ...only, fromRunId, statuses };
    if (mode === 'ids') return { mode, ...only, ids: preset.ids };
    return { mode: 'all', ...only };
  }, [approvedOnly, mode, filter, fromRunId, statuses, preset.ids]);
  useEffect(() => {
    if (mode === 'run' && (!fromRunId || !statuses.length)) { setCount(null); return undefined; }
    let live = true;
    const t = setTimeout(() => api(`${base}/runs/preview`, { method: 'POST', body: select }).then((d) => live && setCount(d.count)).catch(() => live && setCount(null)), 200);
    return () => { live = false; clearTimeout(t); };
  }, [select, base]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (list, value) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const members = [{ value: '', label: 'Nobody yet' }, ...(detail.data?.members.map((m) => ({ value: m.id, label: m.name })) || [])];
  const create = async (e) => {
    const { newRelease, ...body } = formData(e);
    setBusy(true);
    try {
      if (releaseId === 'new') { body.releaseId = (await api(`${base}/releases`, { method: 'POST', body: { name: newRelease } })).id; await onReleases(); setReleaseId(body.releaseId); }
      const run = await api(`${base}/runs`, { method: 'POST', body: { ...body, select } });
      toast(`${run.code} started with ${run.total} tests`);
      onDone(run);
    } catch (err) { toast(err.message, 'error'); setBusy(false); }
  };
  const Check = ({ on, onChange, children }) => <label className="flex items-center gap-1.5"><input type="checkbox" checked={on} onChange={onChange} />{children}</label>;

  return (
    <Modal title="New test run" onClose={onClose}>
      <form onSubmit={create} className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2"><Field name="name" label="Name" required minLength={3} maxLength={150} placeholder="for example Release 2.4 regression" defaultValue={preset.name} /></div>
        <Field name="releaseId" label="Release" value={releaseId} onChange={(e) => setReleaseId(e.target.value)} options={[{ value: '', label: 'No release' }, ...releases.filter((r) => !['RELEASED', 'CANCELLED'].includes(r.status) || r.id === releaseId).map((r) => ({ value: r.id, label: r.name })), { value: 'new', label: 'Add a new release…' }]} />
        {releaseId === 'new' ? <Field name="newRelease" label="New release name" required maxLength={60} placeholder="2.4" /> : <Field name="build" label="Build or version" maxLength={100} placeholder="for example 2.4.1" defaultValue={preset.build} />}
        {releaseId === 'new' && <Field name="build" label="Build or version" maxLength={100} placeholder="for example 2.4.1" />}
        <EnvironmentField defaultValue={preset.environment || project.environment} />
        <Field name="assigneeId" label="Assign all tests to" options={members} />
        <fieldset className="space-y-3 sm:col-span-2">
          <legend className="label-text mb-1">Which test cases?</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {[...(preset.ids ? [['ids', 'The test cases I selected']] : []), ['all', 'All test cases'], ['filter', 'Choose by suite, module, priority or type'], ['run', 'From an earlier run']].map(([v, t]) => (
              <label key={v} className="flex items-center gap-1.5"><input type="radio" name="mode" checked={mode === v} onChange={() => setMode(v)} />{t}</label>
            ))}
          </div>
          {mode === 'filter' && <div className="tile grid gap-3 sm:grid-cols-2">
            <Field label="Suite" options={[{ value: '', label: 'Any suite' }, ...(suiteOptions(detail.data?.suites))]} value={filter.suiteId} onChange={(e) => setFilter({ ...filter, suiteId: e.target.value })} />
            <Field label="Module" placeholder="Any module" value={filter.module} onChange={(e) => setFilter({ ...filter, module: e.target.value })} />
            <div className="flex flex-wrap gap-3 sm:col-span-2">{['P0', 'P1', 'P2', 'P3'].map((p) => <Check key={p} on={filter.priorities.includes(p)} onChange={() => setFilter({ ...filter, priorities: toggle(filter.priorities, p) })}>{p}</Check>)}</div>
            <div className="flex flex-wrap gap-3 sm:col-span-2">{TYPES.map((t) => <Check key={t} on={filter.types.includes(t)} onChange={() => setFilter({ ...filter, types: toggle(filter.types, t) })}>{label(t)}</Check>)}</div>
          </div>}
          {mode === 'run' && <div className="tile grid gap-3">
            <Field label="Earlier run" options={[{ value: '', label: 'Choose a run' }, ...(runs.data?.map((r) => ({ value: r.id, label: `${r.code} ${r.name}` })) || [])]} value={fromRunId} onChange={(e) => setFromRunId(e.target.value)} />
            <div className="flex flex-wrap gap-3">{STATUSES.map((s) => <Check key={s} on={statuses.includes(s)} onChange={() => setStatuses(toggle(statuses, s))}>{label(s)}</Check>)}</div>
          </div>}
          {project.reviewCases && <Check on={approvedOnly} onChange={() => setApprovedOnly(!approvedOnly)}>Only approved test cases</Check>}
          <p role="status" className={count === 0 ? 'text-warn' : 'text-2'}>{count === null ? ' ' : count === 0 ? 'No test cases match this choice.' : <><b>{count}</b> test case{count === 1 ? '' : 's'} will be in this run.</>}</p>
        </fieldset>
        <div className="text-right sm:col-span-2"><button className="btn-primary" disabled={busy || !count}>Start test run</button></div>
      </form>
    </Modal>
  );
}

function RunPage({ code }) {
  const { project, readOnly, owner, user } = useApp();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const url = `${base}/runs/${code}`;
  const state = useLoad(url);
  const detail = useLoad(base);
  const [query, set] = useFilters({ search: '', status: '', who: '' });
  const [picked, setPicked] = useState([]);
  const [current, setCurrent] = useState(null); // id of the test being run
  const [comparing, setComparing] = useState(false);
  const run = state.data;
  const members = detail.data?.members || [];

  const visible = useMemo(() => (run?.items || []).filter((i) => (!query.status || i.status === query.status)
    && (!query.who || (query.who === 'me' ? i.assigneeId === user.id : query.who === 'none' ? !i.assigneeId : i.assigneeId === query.who))
    && (!query.search || `${i.code} ${i.title} ${i.module || ''}`.toLowerCase().includes(query.search.toLowerCase()))), [run, query, user.id]);
  const act = async (path, options, message) => {
    try { await api(`${url}${path}`, options); await state.reload(); if (message) toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const item = run?.items.find((i) => i.id === current);
  // Next: the following test without a result in the list on screen, then from the top.
  const nextAfter = (id) => {
    const at = run.items.findIndex((i) => i.id === id);
    const mine = new Set((query.who ? visible : run.items).map((i) => i.id));
    return [...run.items.slice(at + 1), ...run.items.slice(0, at)].find((i) => i.status === 'NOT_RUN' && i.id !== id && !i.missing && (mine.has(i.id) || (query.who === 'me' && i.assigneeId === user.id)));
  };
  const goNext = () => { const next = nextAfter(current); setCurrent(next?.id || null); if (!next) toast(query.who ? 'No more tests without a result in this list' : 'Every test in this run has a result'); };
  const start = () => {
    const first = visible.find((i) => i.status === 'NOT_RUN' && !i.missing) || run.items.find((i) => i.status === 'NOT_RUN' && !i.missing);
    if (first) setCurrent(first.id);
  };
  const close = async () => {
    const left = run.counts.NOT_RUN;
    if (await confirm(`Close ${run.code}?${left ? ` ${left} test${left === 1 ? ' has' : 's have'} no result yet.` : ''} Closed runs cannot be changed until you reopen them.`, 'Close run')) act('', { method: 'PATCH', body: { state: 'CLOSED' } }, `${run.code} closed`);
  };
  const assign = async (assigneeId) => { if (await act('/assign', { method: 'POST', body: { itemIds: picked, assigneeId: assigneeId || null } }, 'Tests assigned')) setPicked([]); };
  const remove = async () => { if (await confirm(`Delete ${run.code}? Its results stay in the history of each test case.`, 'Delete run')) { try { await api(url, { method: 'DELETE' }); toast(`${run.code} deleted`); navigate('/test-runs'); } catch (err) { toast(err.message, 'error'); } } };
  const again = () => navigate('/test-runs', { state: { create: { fromRunId: run.id, name: `${run.name} (retest)`.slice(0, 150), releaseId: run.releaseId || '', environment: run.environment } } });

  return (
    <Async state={state}>{() => {
      const open = run.state === 'OPEN' && !readOnly;
      const allPicked = visible.length > 0 && visible.every((i) => picked.includes(i.id));
      return (
        <>
          <Link className="link mb-1.5 inline-block text-sm" to="/test-runs">← All test runs</Link>
          <div className="flex flex-wrap items-start gap-2">
            <div className="mr-auto min-w-0"><h1 className="page-title break-words">{run.name}</h1>
              <p className="flex flex-wrap items-center gap-2 text-sm text-2"><Badge value={run.state} />{run.release && <Link className="link" to={`/releases/${project.key}/${run.release.id}`}>Release {run.release.name}</Link>}{[run.code, run.build && `build ${run.build}`, run.environment, `started by ${run.createdBy.name} on ${day(run.createdAt)}`].filter(Boolean).join(' · ')}</p></div>
            {open && run.counts.NOT_RUN > 0 && <button className="btn-primary" onClick={start}>{run.counts.NOT_RUN === run.items.length ? 'Start testing' : 'Continue testing'}</button>}
            <button className="btn" onClick={() => setComparing(true)}>Compare</button>
            {!readOnly && (run.state === 'OPEN' ? <button className="btn" onClick={close}>Close run</button> : <button className="btn" onClick={() => act('', { method: 'PATCH', body: { state: 'OPEN' } }, `${run.code} reopened`)}>Reopen run</button>)}
            {!readOnly && <RowMenu label={run.code} items={[
              { label: 'New run from this one', icon: ListRestart, onClick: again },
              owner && { label: 'Delete run', icon: Trash2, danger: true, onClick: remove },
            ]} />}
          </div>
          <section className="card"><RunProgress counts={run.counts} /></section>
          <FilterBar active={['status', 'who'].filter((k) => query[k]).length} search={<input className="input" placeholder="Search this run" aria-label="Search" value={query.search} onChange={(e) => set({ search: e.target.value })} />}>
            <select className="input" aria-label="Filter by status" value={query.status} onChange={(e) => set({ status: e.target.value })}><option value="">All results</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
            <select className="input" aria-label="Filter by assignee" value={query.who} onChange={(e) => set({ who: e.target.value })}><option value="">Everyone</option><option value="me">Assigned to me</option><option value="none">Not assigned</option>{members.filter((m) => m.id !== user.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          </FilterBar>
          {open && picked.length > 0 && (
            <div className="callout flex flex-wrap items-center gap-2 text-sm" role="region" aria-label="Selected tests"><b>{picked.length} selected</b>
              <select className="input !w-auto" aria-label="Assign selected to" value="" onChange={(e) => assign(e.target.value === 'none' ? '' : e.target.value)}><option value="" disabled>Assign to…</option><option value="none">Nobody</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              <button className="btn btn-sm ml-auto" onClick={() => setPicked([])}>Clear selection</button></div>
          )}
          {visible.length === 0 ? <div className="card text-center text-sm text-2">No tests match.</div> : (
            <div className="card overflow-x-auto !p-0"><table className="stack w-full">
              <thead><tr>{open && <th className="th w-8"><input type="checkbox" aria-label="Select all shown" checked={allPicked} onChange={() => setPicked(allPicked ? [] : visible.map((i) => i.id))} /></th>}{['ID', 'Title', 'Priority', 'Assigned to', 'Result', 'Open bugs', ''].map((h) => <th key={h || 'actions'} className="th">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
              <tbody>{visible.map((i) => (
                <tr key={i.id}>
                  {open && <td className="td"><input type="checkbox" aria-label={`Select ${i.code}`} checked={picked.includes(i.id)} onChange={() => setPicked(picked.includes(i.id) ? picked.filter((p) => p !== i.id) : [...picked, i.id])} /></td>}
                  <td className="td whitespace-nowrap font-mono text-xs">{i.code}</td>
                  <td className="td main">{i.title}{i.missing ? <span className="block text-xs text-2">This test case was deleted</span> : i.module && <span className="block text-xs text-2">{i.module}</span>}</td>
                  <td className="td">{i.priority && <Badge value={i.priority} />}</td>
                  <td className="td" data-empty={i.assignee ? undefined : ''} data-label="Assigned to">{i.assignee?.name || '—'}</td>
                  <td className="td"><Badge value={i.status} /></td>
                  <td className="td" data-empty={i.openBugs.length ? undefined : ''} data-label="Open bugs">{i.openBugs.length === 0 && '—'}{i.openBugs.map((b) => <Link key={b.id} className="link mr-2 whitespace-nowrap text-xs" to={`/bugs/${b.code}`}>{b.code}</Link>)}</td>
                  <td className="td actions whitespace-nowrap">{!i.missing && <button className={open ? 'btn-soft btn-sm' : 'btn btn-sm'} onClick={() => setCurrent(i.id)}>{!open ? 'View' : i.status === 'NOT_RUN' ? 'Run' : 'Run again'}</button>}
                    {open && i.status === 'NOT_RUN' && <button className="btn-ghost btn-sm ml-1" aria-label={`Remove ${i.code} from this run`} title="Remove from this run" onClick={() => act(`/items/${i.id}`, { method: 'DELETE' }, `${i.code} removed from the run`)}>✕</button>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {item && <ExecuteCase key={item.id} caseId={item.testCaseId} run={run} item={item} position={`${run.items.indexOf(item) + 1} of ${run.items.length}`} onNext={open ? goNext : undefined} onSaved={state.reload} onClose={() => { setCurrent(null); state.reload(); }} />}
          {comparing && <Compare base={base} run={run} onClose={() => setComparing(false)} />}
        </>
      );
    }}</Async>
  );
}

function Compare({ base, run, onClose }) {
  const runs = useLoad(`${base}/runs`);
  const others = runs.data?.filter((r) => r.id !== run.id) || [];
  const [picked, setPicked] = useState('');
  const other = picked || others.find((r) => r.createdAt < run.createdAt)?.id || others[0]?.id || '';
  return (
    <Modal title={`Compare ${run.code} with an earlier run`} wide onClose={onClose}>
      <Async state={runs}>{() => (others.length === 0 ? <p className="text-sm text-2">There is no other run in this project yet.</p> : (
        <div className="space-y-4 text-sm">
          <Field label="Compare with" options={others.map((r) => ({ value: r.id, label: `${r.code} ${r.name}` }))} value={other} onChange={(e) => setPicked(e.target.value)} />
          <Differences key={other} path={`${base}/runs/${run.id}/compare/${other}`} />
        </div>
      ))}</Async>
    </Modal>
  );
}

function Differences({ path }) {
  const state = useLoad(path);
  return (
    <Async state={state}>{(d) => (
      <div className="space-y-3" data-testid="run-differences">
        {[['newFailures', 'New failures'], ['stillFailing', 'Still failing'], ['fixed', 'Failed before, pass now'], ['notRunYet', 'Had a result before, not run yet'], ['onlyBefore', 'Only in the earlier run']].map(([key, title]) => (
          <details key={key} open={d[key].length > 0 && d[key].length <= 20} className="tile"><summary className="cursor-pointer font-semibold">{title}: {d[key].length}</summary>
            <ul className="mt-2 space-y-1.5">{d[key].map((r) => <li key={r.code} className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{r.code}</span><span className="mr-auto">{r.title}</span>{r.before && <Badge value={r.before} />}{r.now && <>→ <Badge value={r.now} /></>}</li>)}</ul></details>
        ))}
      </div>
    )}</Async>
  );
}
