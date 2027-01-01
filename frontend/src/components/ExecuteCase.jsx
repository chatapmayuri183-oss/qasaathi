import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../App.jsx';
import EnvironmentField from './EnvironmentField.jsx';
import Attachments, { ACCEPT, fileNameOf } from './Attachments.jsx';
import { Review, Versions } from './CaseHistory.jsx';
import { CustomValues, useCustomFields } from './CustomFields.jsx';
import { fillRow } from './DataTable.jsx';
import CopyLink from './CopyLink.jsx';
import { Paperclip } from 'lucide-react';
import { api, label, store, upload, dateTime } from '../lib/api.js';
import { Async, Badge, Field, Modal, useLoad, useUi } from './ui.jsx';

export const RESULTS = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];
const SOURCES = { API: 'API collection', AUTOMATION: 'Automation Lab', CI: 'Automated' };
const STEP_RESULTS = ['NOT_RUN', ...RESULTS];
const KEYS = { p: 'PASSED', f: 'FAILED', b: 'BLOCKED', s: 'SKIPPED' };
const typing = (el) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName);
const failedRows = (table, results) => { const bad = (table.rows || []).filter((_, i) => results[i] === 'FAILED'); return bad.length ? `\n\nFails with:\n${bad.map((r) => table.columns.map((c, i) => `${c}: ${r[i] || '(empty)'}`).join(', ')).join('\n')}` : ''; };
const stepsText = (steps) => steps.map((s, i) => `${i + 1}. ${s}`).join('\n');

/**
 * Runs one test case and shows its history. Used on the Test Cases page, and inside a test run (`run` and `item`).
 * In a run, saving a result opens the next test (`onNext`).
 */
export default function ExecuteCase({ caseId, run, item, position, onNext, onClose, onSaved }) {
  const { project, readOnly } = useApp();
  const base = `/projects/${project.id}`;
  const state = useLoad(`${base}/testcases/${caseId}`);
  const { toast } = useUi();
  const navigate = useNavigate();
  const fields = useCustomFields(project.id, 'CASE');
  const [steps, setSteps] = useState({});
  const [rows, setRows] = useState({}); // result of each data row
  const [row, setRow] = useState(0); // the row whose values are shown in the steps
  const [versions, setVersions] = useState(false);
  const [actual, setActual] = useState('');
  const [build, setBuild] = useState(store.get(`build-${project.id}`) || '');
  const [environment, setEnvironment] = useState(project.environment);
  const [saved, setSaved] = useState(null); // the result just recorded
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState([]); // sent after the result is saved
  const [needActual, setNeedActual] = useState(false);
  const actualRef = useRef(null);
  const tc = state.data;
  const locked = readOnly || run?.state === 'CLOSED' || !!tc?.archivedAt;

  const finish = () => (onNext ? onNext() : onClose());
  const record = async (status) => {
    if (busy || !tc || saved) return;
    if (status === 'FAILED' && !actual.trim()) { setNeedActual(true); actualRef.current?.focus(); return; }
    if (status === 'PASSED' && [...Object.values(steps), ...Object.values(rows)].some((s) => s === 'FAILED' || s === 'BLOCKED')) { toast('A test cannot pass while a step or a data row is failed or blocked', 'error'); return; }
    setBusy(true);
    try {
      const url = run ? `${base}/runs/${run.id}/items/${item.id}/execute` : `${base}/testcases/${caseId}/execute`;
      const result = await api(url, { method: 'POST', body: { status, actualResult: actual, stepResults: tc.steps.map((_, i) => steps[i] || 'NOT_RUN'), rowResults: (tc.dataTable.rows || []).map((_, i) => rows[i] || 'NOT_RUN'), ...(!run && { build, environment }) } });
      if (!run) store.set(`build-${project.id}`, build);
      let left = 0;
      for (const file of files) { try { await upload(`${base}/testcases/results/${result.id}/attachments`, file, fileNameOf(file)); } catch (err) { left += 1; toast(err.message, 'error'); } }
      setFiles([]);
      onSaved?.(result);
      toast(`${tc.code} recorded as ${label(status)}${left ? `, but ${left} file(s) were not attached` : ''}`);
      // Stay only when there is a next step to offer: report the failure, or check a fixed bug.
      const retest = result.openBugs.filter((b) => ['FIXED', 'RETEST'].includes(b.status));
      if (status === 'FAILED' || (status === 'PASSED' && retest.length)) { setSaved({ ...result, retest }); state.reload(); } else finish();
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  };

  // P, F, B and S record a result, as long as nobody is typing in a field.
  useEffect(() => {
    if (locked) return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelectorAll('dialog[open]').length > 1) return;
      const status = KEYS[e.key.toLowerCase()];
      if (status) { e.preventDefault(); record(status); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const reportBug = () => navigate('/bugs', { state: { draft: {
    title: `${tc.code} failed: ${tc.title}`.slice(0, 200), module: tc.module, testCaseId: tc.id, executionId: saved.id,
    steps: stepsText(tc.steps) + failedRows(tc.dataTable, rows), expectedResult: tc.expectedResult, actualResult: actual, environment: saved.environment,
    description: saved.build ? `Found in build ${saved.build}` : '',
  } } });
  const retest = async (bug) => {
    try {
      const updated = await api(`${base}/bugs/${bug.id}/retest`, { method: 'POST', body: { executionId: saved.id } });
      toast(`${bug.code} is now ${label(updated.status)}`);
      setSaved((s) => ({ ...s, retest: s.retest.filter((b) => b.id !== bug.id) }));
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <Modal title={run ? `${run.code} · test ${position}` : 'Execute test case'} onClose={onClose} dirty={!saved && (!!actual.trim() || files.length > 0)}>
      <Async state={state}>{() => (
        <div className="space-y-3 text-sm" onPaste={locked || saved ? undefined : (e) => { const pasted = [...e.clipboardData.files]; if (pasted.length) { e.preventDefault(); setFiles((f) => [...f, ...pasted].slice(0, 10)); } }}>
          <div className="flex flex-wrap items-center gap-2"><p className="mr-auto font-semibold">{tc.code} — {tc.title}</p><button className="btn btn-sm" onClick={() => setVersions(true)}>Version {tc.version}</button>{!run && <CopyLink path={`/test-cases/${tc.code}`} />}</div>
          {tc.archivedAt && <p className="callout">This test case is archived. Restore it to run it again.</p>}
          {tc.unstable && <p className="callout tone-warn">Unstable: the automated result of this test switched {tc.unstable.switches} times in its last {tc.unstable.results.length} runs.</p>}
          {tc.preconditions && <p className="whitespace-pre-wrap"><b>Preconditions:</b> {tc.preconditions}</p>}
          {tc.testData && <p className="whitespace-pre-wrap"><b>Test data:</b> {tc.testData}</p>}
          {tc.requirements?.length > 0 && <p><b>Requirements:</b> {tc.requirements.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link className="link" to={`/requirements/${r.code}`}>{r.code}</Link> {r.title}</span>)}</p>}
          {tc.recheck && <div className="callout tone-warn flex flex-wrap items-center gap-2"><span className="mr-auto"><b>Check again:</b> {tc.recheck.split(' ').join(', ')} changed after this test case was written.</span>
            {!readOnly && <button className="btn btn-sm" onClick={async () => { try { await api(`${base}/testcases/${tc.id}/checked`, { method: 'POST' }); await state.reload(); toast('Marked as still right'); } catch (err) { toast(err.message, 'error'); } }}>It is still right</button>}</div>}
          <CustomValues fields={fields} values={tc.custom} />
          {project.reviewCases && !run && <Review base={base} tc={tc} onChange={state.reload} />}
          {tc.dataTable.rows?.length > 0 && <DataRows table={tc.dataTable} results={rows} row={row} onRow={setRow} onResult={!locked && !saved ? (i, v) => { setRows({ ...rows, [i]: v }); setRow(i); } : undefined} />}
          {tc.steps.map((s, i) => (
            <div key={i} className="flex items-center justify-between gap-2"><span className="min-w-0 break-words">{tc.stepShared[i] && tc.stepShared[i] !== tc.stepShared[i - 1] && <span className="block text-xs text-2">Shared steps: {tc.stepShared[i]}</span>}{i + 1}. {fillRow(s, tc.dataTable, row)}{tc.stepExpected[i] && <span className="block pl-4 text-2">Expected: {fillRow(tc.stepExpected[i], tc.dataTable, row)}</span>}</span>
              {!locked && !saved && <select className="input !w-32 shrink-0" aria-label={`Result of step ${i + 1}`} value={steps[i] || 'NOT_RUN'} onChange={(e) => setSteps({ ...steps, [i]: e.target.value })}>
                {STEP_RESULTS.map((v) => <option key={v} value={v}>{label(v)}</option>)}
              </select>}</div>
          ))}
          <p className="whitespace-pre-wrap"><b>Expected:</b> {fillRow(tc.expectedResult, tc.dataTable, row)}</p>

          {!locked && !saved && <>
            {run
              ? <p className="text-2">Saved with {run.build ? <>build <b>{run.build}</b>, </> : ''}environment <b>{run.environment || 'not set'}</b>.</p>
              : <div className="grid gap-3 sm:grid-cols-2">
                <Field name="build" label="Build or version" placeholder="for example 2.4.1" maxLength={100} value={build} onChange={(e) => setBuild(e.target.value)} />
                <EnvironmentField value={environment} onChange={(e) => setEnvironment(e.target.value)} />
              </div>}
            <Field name="actual" label="Actual result (required for Failed)" as="textarea" ref={actualRef} value={actual} aria-invalid={needActual || undefined} onChange={(e) => { setActual(e.target.value); setNeedActual(false); }} />
<div className="flex flex-wrap items-center gap-2 text-xs text-2">
              <label className="btn btn-sm cursor-pointer"><Paperclip size={14} />Add screenshots
                <input type="file" multiple className="sr-only" aria-label="Add screenshots" accept={ACCEPT} onChange={(e) => { const chosen = [...e.target.files]; e.target.value = ''; setFiles((f) => [...f, ...chosen].slice(0, 10)); }} /></label>
              {files.length === 0 ? <span>or press Ctrl+V to paste one</span> : files.map((f, i) => <span key={i} className="tag tone-neutral">{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>✕</button></span>)}
            </div>
            {needActual && <p role="alert" className="text-fail">Write what happened, then press Mark Failed again.</p>}
            <div className="flex flex-wrap gap-2">
              {RESULTS.map((s) => <button key={s} disabled={busy} className={s === 'PASSED' ? 'btn-primary' : 'btn'} title={`Key: ${s[0]}`} onClick={() => record(s)}>Mark {label(s)}</button>)}
              {onNext && <button className="btn-ghost ml-auto" onClick={onNext}>Next without a result</button>}
            </div>
            <p className="hidden text-xs text-2 sm:block">Faster with keys: P passed, F failed, B blocked, S skipped (when you are not typing in a box).</p>
          </>}

          {saved && (
            <section className="tile space-y-2" aria-label="Next step">
              <p className="flex items-center gap-2"><Badge value={saved.status} />{saved.status === 'FAILED' ? 'The failure is saved.' : 'The pass is saved.'}</p>
              {saved.retest.map((b) => (
                <p key={b.id} className="flex flex-wrap items-center gap-2"><span><b>{b.code}</b> {b.title}: {saved.status === 'PASSED' ? 'this test now passes. Is the bug fixed?' : 'it was marked fixed, but the test failed again.'}</span>
                  <button className="btn-soft btn-sm" onClick={() => retest(b)}>{saved.status === 'PASSED' ? `Mark ${b.code} verified` : `Reopen ${b.code}`}</button></p>
              ))}
              <div className="flex flex-wrap gap-2">
                {saved.status === 'FAILED' && <button className="btn-danger" onClick={reportBug}>Report bug from this failure</button>}
                <button className="btn-primary" onClick={finish}>{onNext ? 'Next test' : 'Done'}</button>
              </div>
            </section>
          )}

          {tc.bugs.length > 0 && <>
            <h3 className="pt-2 font-semibold">Bugs from this test</h3>
            {tc.bugs.map((b) => <p key={b.id} className="flex flex-wrap items-center gap-2"><Badge value={b.status} /><Link className="link" to={`/bugs/${b.code}`}>{b.code}</Link>{b.title}</p>)}
          </>}
          <h3 className="pt-2 font-semibold">Execution history</h3>
          {tc.executions.length === 0 && <p className="text-2">Not executed yet.</p>}
          {tc.executions.map((x) => <HistoryRow key={x.id} result={x} tc={tc} path={`${base}/testcases/results/${x.id}`} canChange={!readOnly && x.run?.state !== 'CLOSED'} onChange={state.reload} />)}
          {versions && <Versions base={base} tc={tc} onClose={() => setVersions(false)} onChange={state.reload} />}
        </div>
      )}</Async>
    </Modal>
  );
}

/** The rows of test data with the result of each. Choosing a row fills its values into the steps. */
function DataRows({ table, results, row, onRow, onResult }) {
  return (
    <div className="tile overflow-x-auto !p-0"><table className="w-full" aria-label="Data rows">
      <thead><tr>{table.columns.map((c) => <th key={c} className="th">{c}</th>)}<th className="th">Test result</th></tr></thead>
      <tbody>{table.rows.map((r, i) => (
        <tr key={i} style={row === i ? { background: 'var(--surface-2)' } : undefined}>{r.map((v, c) => <td key={c} className="td">{c === 0 && onRow ? <button className="link text-left" aria-pressed={row === i} title="Show the steps with these values" onClick={() => onRow(row === i ? null : i)}>{v || '(empty)'}</button> : v || '(empty)'}</td>)}
          <td className="td">{onResult ? <select className="input !w-32" aria-label={`Result of data row ${i + 1}`} value={results[i] || 'NOT_RUN'} onChange={(e) => onResult(i, e.target.value)}>{STEP_RESULTS.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select> : label(results?.[i] || 'NOT_RUN')}</td></tr>
      ))}</tbody></table></div>
  );
}

function HistoryRow({ result: x, tc, path, canChange, onChange }) {
  const where = [x.run && `${x.run.code} ${x.run.name}`, x.build && `build ${x.build}`, x.environment].filter(Boolean).join(' · ');
  const old = x.snapshot && x.caseVersion !== tc.version;
  return (
    <details className="tile">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1"><Badge value={x.status} /><span>{x.executedBy.name} · {dateTime(x.executedAt)}</span>
        {x.source !== 'MANUAL' && <span className="tag tone-neutral">{SOURCES[x.source]}</span>}{where && <span className="text-2">{where}</span>}{x.attachments.length > 0 && <span className="flex items-center gap-1 text-2"><Paperclip size={13} aria-hidden="true" />{x.attachments.length} file{x.attachments.length === 1 ? '' : 's'}</span>}{old && <span className="tag tone-warn">Test case changed since</span>}</summary>
      <div className="mt-2 space-y-1">
        {x.actualResult && <p className="whitespace-pre-wrap"><b>Actual:</b> {x.actualResult}</p>}
        {!x.snapshot ? <p className="text-2">Recorded before the tested steps were kept with each result.</p> : <>
          {old && <p className="text-2">These are the steps as they were tested (version {x.caseVersion}; now version {tc.version}).</p>}
          {x.snapshot.steps.map((s, i) => <p key={i} className="flex items-start justify-between gap-2"><span>{i + 1}. {s}{x.snapshot.stepExpected?.[i] && <span className="block pl-4 text-2">Expected: {x.snapshot.stepExpected[i]}</span>}</span><span className="shrink-0 text-2">{label(x.stepResults[i] || 'NOT_RUN')}</span></p>)}
          <p className="whitespace-pre-wrap"><b>Expected:</b> {x.snapshot.expectedResult}</p>
          {x.snapshot.dataTable && <DataRows table={x.snapshot.dataTable} results={x.rowResults} />}
        </>}
        {(x.attachments.length > 0 || canChange) && <Attachments path={path} files={x.attachments} what="result" readOnly={!canChange} onChange={onChange} />}
      </div>
    </details>
  );
}
