import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../App.jsx';
import Attachments, { ACCEPT, fileNameOf } from './Attachments.jsx';
import CopyLink from './CopyLink.jsx';
import { Paperclip } from 'lucide-react';
import { api, label, store, upload } from '../lib/api.js';
import { Async, Badge, Field, Modal, useLoad, useUi } from './ui.jsx';

export const RESULTS = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];
const SOURCES = { API: 'API collection', AUTOMATION: 'Automation Lab', CI: 'Automated' };
const STEP_RESULTS = ['NOT_RUN', ...RESULTS];
const KEYS = { p: 'PASSED', f: 'FAILED', b: 'BLOCKED', s: 'SKIPPED' };
const typing = (el) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName);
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
  const [steps, setSteps] = useState({});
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
    if (status === 'PASSED' && Object.values(steps).some((s) => s === 'FAILED' || s === 'BLOCKED')) { toast('A test cannot pass while a step is failed or blocked', 'error'); return; }
    setBusy(true);
    try {
      const url = run ? `${base}/runs/${run.id}/items/${item.id}/execute` : `${base}/testcases/${caseId}/execute`;
      const result = await api(url, { method: 'POST', body: { status, actualResult: actual, stepResults: tc.steps.map((_, i) => steps[i] || 'NOT_RUN'), ...(!run && { build, environment }) } });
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
    steps: stepsText(tc.steps), expectedResult: tc.expectedResult, actualResult: actual, environment: saved.environment,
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
          <div className="flex flex-wrap items-center gap-2"><p className="mr-auto font-semibold">{tc.code} — {tc.title}</p>{!run && <CopyLink path={`/test-cases/${tc.code}`} />}</div>
          {tc.archivedAt && <p className="callout">This test case is archived. Restore it to run it again.</p>}
          {tc.preconditions && <p className="whitespace-pre-wrap"><b>Preconditions:</b> {tc.preconditions}</p>}
          {tc.testData && <p className="whitespace-pre-wrap"><b>Test data:</b> {tc.testData}</p>}
          {tc.requirements?.length > 0 && <p><b>Requirements:</b> {tc.requirements.map((r) => `${r.code} ${r.title}`).join(', ')}</p>}
          {tc.steps.map((s, i) => (
            <div key={i} className="flex items-center justify-between gap-2"><span className="min-w-0 break-words">{i + 1}. {s}{tc.stepExpected[i] && <span className="block pl-4 text-2">Expected: {tc.stepExpected[i]}</span>}</span>
              {!locked && !saved && <select className="input !w-32 shrink-0" aria-label={`Result of step ${i + 1}`} value={steps[i] || 'NOT_RUN'} onChange={(e) => setSteps({ ...steps, [i]: e.target.value })}>
                {STEP_RESULTS.map((v) => <option key={v} value={v}>{label(v)}</option>)}
              </select>}</div>
          ))}
          <p className="whitespace-pre-wrap"><b>Expected:</b> {tc.expectedResult}</p>

          {!locked && !saved && <>
            {run
              ? <p className="text-2">Saved with {run.build ? <>build <b>{run.build}</b>, </> : ''}environment <b>{run.environment || 'not set'}</b>.</p>
              : <div className="grid gap-3 sm:grid-cols-2">
                <Field name="build" label="Build or version" placeholder="for example 2.4.1" maxLength={100} value={build} onChange={(e) => setBuild(e.target.value)} />
                <Field name="environment" label="Environment" maxLength={100} value={environment} onChange={(e) => setEnvironment(e.target.value)} />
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
        </div>
      )}</Async>
    </Modal>
  );
}

function HistoryRow({ result: x, tc, path, canChange, onChange }) {
  const where = [x.run && `${x.run.code} ${x.run.name}`, x.build && `build ${x.build}`, x.environment].filter(Boolean).join(' · ');
  const old = x.snapshot && x.caseVersion !== tc.version;
  return (
    <details className="tile">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1"><Badge value={x.status} /><span>{x.executedBy.name} · {new Date(x.executedAt).toLocaleString()}</span>
        {x.source !== 'MANUAL' && <span className="tag tone-neutral">{SOURCES[x.source]}</span>}{where && <span className="text-2">{where}</span>}{x.attachments.length > 0 && <span className="flex items-center gap-1 text-2"><Paperclip size={13} aria-hidden="true" />{x.attachments.length} file{x.attachments.length === 1 ? '' : 's'}</span>}{old && <span className="tag tone-warn">Test case changed since</span>}</summary>
      <div className="mt-2 space-y-1">
        {x.actualResult && <p className="whitespace-pre-wrap"><b>Actual:</b> {x.actualResult}</p>}
        {!x.snapshot ? <p className="text-2">Recorded before the tested steps were kept with each result.</p> : <>
          {old && <p className="text-2">These are the steps as they were tested (version {x.caseVersion}; now version {tc.version}).</p>}
          {x.snapshot.steps.map((s, i) => <p key={i} className="flex items-start justify-between gap-2"><span>{i + 1}. {s}{x.snapshot.stepExpected?.[i] && <span className="block pl-4 text-2">Expected: {x.snapshot.stepExpected[i]}</span>}</span><span className="shrink-0 text-2">{label(x.stepResults[i] || 'NOT_RUN')}</span></p>)}
          <p className="whitespace-pre-wrap"><b>Expected:</b> {x.snapshot.expectedResult}</p>
        </>}
        {(x.attachments.length > 0 || canChange) && <Attachments path={path} files={x.attachments} what="result" readOnly={!canChange} onChange={onChange} />}
      </div>
    </details>
  );
}
