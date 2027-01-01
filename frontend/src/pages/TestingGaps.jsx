import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SearchCheck } from 'lucide-react';
import { useApp } from '../App.jsx';
import { Async, EmptyState, Field, Modal, ModuleTitle, formData, useLoad, useUi } from '../components/ui.jsx';
import { api, dateOnly } from '../lib/api.js';

const KINDS = [
  ['GAP', 'Not tested', 'Something important that no test case checks.'],
  ['DUPLICATE', 'Tested twice', 'Test cases that seem to say the same. One may be enough.'],
  ['OLD', 'Old or never run', 'Tests that may no longer be right or needed.'],
];
const STATES = [['OPEN', 'Open'], ['ACCEPTED', 'Accepted'], ['REJECTED', 'Rejected']];
const pageOf = (code) => (/-REQ-\d+$/.test(code) ? 'requirements' : /-BUG-\d+$/.test(code) ? 'bugs' : 'test-cases');

/** Questions about the testing itself. The app and the AI ask; a person answers each one. */
export default function TestingGaps() {
  const { project, readOnly } = useApp();
  const { toast } = useUi();
  const url = `/projects/${project.id}/testing-points`;
  const state = useLoad(url);
  const [busy, setBusy] = useState('');
  const [shown, setShown] = useState('OPEN');
  const [answering, setAnswering] = useState(null); // { point, state }

  const check = async (ai) => {
    setBusy(ai ? 'ai' : 'app');
    try {
      const { points } = await api(`${url}/check`, { method: 'POST', body: { ai } });
      await state.reload(); setShown('OPEN');
      const open = points.filter((p) => p.state === 'OPEN').length;
      toast(open ? `${open} point${open === 1 ? '' : 's'} to look at` : 'No open points');
    } catch (err) { toast(err.message, 'error'); }
    setBusy('');
  };
  const answer = async (point, next, reason = '') => {
    try { await api(`${url}/${point.id}`, { method: 'PATCH', body: { state: next, reason } }); await state.reload(); setAnswering(null); toast('Saved'); } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Testing Gaps</ModuleTitle>
        {!readOnly && state.data?.ai && <button className="btn" disabled={!!busy} onClick={() => check(true)}>{busy === 'ai' ? 'The AI is reading…' : 'Ask the AI too'}</button>}
        {!readOnly && <button className="btn-primary" disabled={!!busy} onClick={() => check(false)}>{busy === 'app' ? 'Checking…' : 'Check my testing'}</button>}
      </div>
      <p className="max-w-3xl text-sm text-2">Finds what your testing may be missing: requirements without a test, tests that repeat each other, and old tests. You decide about every point; nothing is changed for you.</p>
      {state.data && !state.data.ai && !readOnly && <p className="callout tone-info text-sm">The AI is not set up, so only the check without AI is available. It needs no key and is free.</p>}
      <Async state={state}>{({ points }) => {
        const visible = points.filter((p) => p.state === shown);
        if (!points.length) return <div className="card !p-0"><EmptyState icon={SearchCheck}><p className="font-medium text-[color:var(--text)]">Nothing checked yet</p>{readOnly ? 'A tester can start the check.' : 'Press “Check my testing” to start.'}</EmptyState></div>;
        return (
          <>
            <div className="seg-group" role="tablist">{STATES.map(([id, text]) => (
              <button key={id} role="tab" aria-selected={shown === id} className={shown === id ? 'seg-on' : 'seg'} onClick={() => setShown(id)}>{text} ({points.filter((p) => p.state === id).length})</button>
            ))}</div>
            {!visible.length && <div className="card !p-0"><EmptyState icon={SearchCheck}>{shown === 'OPEN' ? 'Every point has an answer.' : 'None yet.'}</EmptyState></div>}
            {KINDS.map(([kind, title, hint]) => {
              const list = visible.filter((p) => p.kind === kind);
              return list.length > 0 && (
                <section key={kind} className="card !p-5" aria-label={title}>
                  <h2 className="text-base font-semibold">{title} <span className="font-normal text-2">({list.length})</span></h2><p className="mb-2 text-sm text-2">{hint}</p>
                  <ul className="text-sm">{list.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-theme py-3 last:pb-0">
                      <div className="min-w-0 flex-1 basis-72"><p className="break-words">{p.text}{p.byAi && <span className="tag tone-info ml-2">AI</span>}</p>
                        {p.codes.length > 0 && <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">{p.codes.map((c) => <Link key={c} className="link" to={`/${pageOf(c)}/${c}`}>{c}</Link>)}</p>}
                        {p.state !== 'OPEN' && <p className="mt-0.5 text-xs text-2">{p.decidedBy?.name && `${p.decidedBy.name}, `}{dateOnly(p.decidedAt)}{p.reason && `: ${p.reason}`}</p>}</div>
                      {!readOnly && (p.state === 'OPEN' ? (
                        <div className="flex gap-2">
                          {kind === 'GAP' && p.codes.length === 1 && pageOf(p.codes[0]) === 'requirements' && <Link className="btn-soft btn-sm" to="/test-cases" state={{ create: { requirementRef: p.codes[0] } }}>Write a test</Link>}
                          <button className="btn btn-sm" onClick={() => setAnswering({ point: p, state: 'ACCEPTED' })}>Accept</button><button className="btn btn-sm" onClick={() => setAnswering({ point: p, state: 'REJECTED' })}>Reject</button>
                        </div>
                      ) : <button className="btn btn-sm" onClick={() => answer(p, 'OPEN')}>Open again</button>)}
                    </li>
                  ))}</ul>
                </section>
              );
            })}
          </>
        );
      }}</Async>
      {answering && (
        <Modal title={answering.state === 'ACCEPTED' ? 'Accept this point' : 'Reject this point'} onClose={() => setAnswering(null)}>
          <form className="space-y-3 text-sm" onSubmit={(e) => answer(answering.point, answering.state, formData(e).reason)}>
            <p>{answering.point.text}</p>
            <Field name="reason" as="textarea" maxLength={1000} required={answering.state === 'REJECTED'} label={answering.state === 'ACCEPTED' ? 'What will you do about it? (optional)' : 'Why does it not matter?'} />
            <div className="text-right"><button className="btn-primary">{answering.state === 'ACCEPTED' ? 'Accept' : 'Reject'}</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
