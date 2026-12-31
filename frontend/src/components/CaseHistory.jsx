import { useState } from 'react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, Field, Modal, formData, useLoad, useUi } from './ui.jsx';

export const REVIEW = { IN_REVIEW: ['Waiting for review', 'tone-info'], APPROVED: ['Approved', 'tone-pass'], CHANGES: ['Changes asked for', 'tone-warn'], DRAFT: ['Not reviewed', 'tone-neutral'] };
export const ReviewTag = ({ state }) => { const [text, tone] = REVIEW[state || 'DRAFT']; return <span className={`tag ${tone}`}>{text}</span>; };
export const reviewers = (members, user) => (members || []).filter((m) => m.id !== user.id && ['LEAD', 'TESTER'].includes(m.projectRole));
const DID = { REQUESTED: 'asked for a review', APPROVED: 'approved it', CHANGES: 'asked for changes' };

/** Review of one test case: ask a colleague, approve, or say what has to change. */
export function Review({ base, tc, onChange }) {
  const { user, owner, readOnly } = useApp();
  const { toast } = useUi();
  const detail = useLoad(base);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const send = async (body, message) => {
    try { await api(`${base}/testcases/${tc.id}/review`, { method: 'POST', body }); toast(message); setAsking(false); setNote(''); onChange(); } catch (err) { toast(err.message, 'error'); }
  };
  const people = reviewers(detail.data?.members, user);
  const askedBy = tc.reviews.find((r) => r.action === 'REQUESTED')?.user.id;
  const mine = !readOnly && tc.reviewState === 'IN_REVIEW' && askedBy !== user.id && (tc.reviewer?.id === user.id || owner);
  return (
    <section className="tile space-y-2" aria-label="Review">
      <p className="flex flex-wrap items-center gap-2"><b>Review</b><ReviewTag state={tc.reviewState} />{tc.reviewState === 'IN_REVIEW' && tc.reviewer && <span className="text-2">by {tc.reviewer.name}</span>}
        {!readOnly && !tc.archivedAt && !asking && tc.reviewState !== 'APPROVED' && <button className="btn btn-sm ml-auto" onClick={() => setAsking(true)}>{tc.reviewState === 'IN_REVIEW' ? 'Ask someone else' : 'Ask for a review'}</button>}</p>
      {asking && (people.length === 0 ? <p className="text-2">Nobody else in this project can review yet. Add a tester or a lead under Projects.</p> : (
        <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => send({ action: 'REQUEST', ...formData(e) }, 'Review asked for')}>
          <Field name="reviewerId" label="Who reviews it?" options={people.map((m) => ({ value: m.id, label: m.name }))} /><Field name="note" label="Message (optional)" maxLength={2000} /><button className="btn-primary">Send</button></form>
      ))}
      {mine && <div className="space-y-2"><Field label="Comment (needed when you ask for changes)" as="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex flex-wrap gap-2"><button className="btn-primary" onClick={() => send({ action: 'APPROVE', note }, `${tc.code} approved`)}>Approve</button><button className="btn" onClick={() => send({ action: 'CHANGES', note }, 'Changes asked for')}>Ask for changes</button></div></div>}
      {tc.reviews.length > 0 && <details><summary className="cursor-pointer text-2">Earlier review steps ({tc.reviews.length})</summary>
        <ul className="mt-1 space-y-1">{tc.reviews.map((r) => <li key={r.id}><b>{r.user.name}</b> {DID[r.action]} <span className="text-2">(version {r.version}, {new Date(r.createdAt).toLocaleString()})</span>{r.note && <span className="block whitespace-pre-wrap pl-3">{r.note}</span>}</li>)}</ul></details>}
    </section>
  );
}

/** Which lines were added or removed between two texts. */
export function lineChanges(before, after) {
  const n = before.length; const m = after.length;
  const same = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) same[i][j] = before[i] === after[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const out = []; let i = 0; let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) { out.push([' ', before[i]]); i += 1; j += 1; }
    else if (j >= m || (i < n && same[i + 1][j] >= same[i][j + 1])) { out.push(['-', before[i]]); i += 1; }
    else { out.push(['+', after[j]]); j += 1; }
  }
  return out;
}
const PARTS = [
  ['Title', (d) => [d.title]], ['Preconditions', (d) => d.preconditions.split('\n')],
  ['Steps', (d) => d.shown.steps.map((s, i) => `${s}${d.shown.stepExpected[i] ? ` → ${d.shown.stepExpected[i]}` : ''}`)],
  ['Test data', (d) => d.testData.split('\n')], ['Data rows', (d) => (d.dataTable?.columns?.length ? [d.dataTable.columns, ...d.dataTable.rows].map((r) => r.join(' | ')) : [])],
  ['Expected result', (d) => d.expectedResult.split('\n')],
];

/** All versions of a test case. Two can be compared, and an old one can be put back. */
export function Versions({ base, tc, onClose, onChange }) {
  const { readOnly } = useApp();
  const { toast, confirm } = useUi();
  const state = useLoad(`${base}/testcases/${tc.id}/versions`);
  const [picked, setPicked] = useState(null);
  const restore = async (v) => {
    if (!(await confirm(`Go back to version ${v.version}? It becomes a new version, so nothing is lost.`, 'Go back'))) return;
    try { await api(`${base}/testcases/${tc.id}/versions/${v.version}/restore`, { method: 'POST' }); toast(`${tc.code} is back to version ${v.version}`); onChange(); onClose(); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <Modal title={`Versions of ${tc.code}`} wide onClose={onClose}>
      <Async state={state}>{(list) => {
        const v = list.find((x) => x.version === picked) || list[0];
        const before = list.find((x) => x.version < v.version);
        const changes = PARTS.map(([name, get]) => [name, lineChanges(before ? get(before.data) : [], get(v.data)).filter(([, t]) => t)]).filter(([, l]) => l.length && (!before || l.some(([sign]) => sign !== ' ')));
        return (
          <div className="grid items-start gap-4 text-sm sm:grid-cols-[14rem_minmax(0,1fr)]">
            <ul className="max-h-96 space-y-1 overflow-y-auto">{list.map((x) => (
              <li key={x.id}><button className={`tile w-full text-left ${x === v ? 'ring-2 ring-[var(--brand)]' : ''}`} aria-pressed={x === v} onClick={() => setPicked(x.version)}><b>Version {x.version}</b>{x.version === tc.version && ' (now)'}<span className="block text-xs text-2">{x.user?.name} · {new Date(x.createdAt).toLocaleString()}</span>{x.note && <span className="block text-xs">{x.note}</span>}</button></li>
            ))}</ul>
            <div className="min-w-0 space-y-3" data-testid="version">
              <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-semibold">{before ? `What changed from version ${before.version} to ${v.version}` : `Version ${v.version}`}</h3>
                {!readOnly && v.version !== tc.version && <button className="btn btn-sm" onClick={() => restore(v)}>Go back to version {v.version}</button>}</div>
              {changes.length === 0 && <p className="text-2">Nothing in the text changed.</p>}
              {changes.map(([name, l]) => <div key={name}><b>{name}</b>{l.map(([sign, t], i) => (
                <p key={i} className={`break-words whitespace-pre-wrap rounded px-2 ${before && sign === '+' ? 'tone-pass' : before && sign === '-' ? 'tone-warn line-through' : ''}`} style={before && sign !== ' ' ? { background: 'color-mix(in srgb, var(--tone-fill) 14%, transparent)' } : undefined}>{before && <span className="sr-only">{sign === '+' ? 'Added: ' : sign === '-' ? 'Removed: ' : ''}</span>}{t}</p>))}</div>)}
            </div>
          </div>
        );
      }}</Async>
    </Modal>
  );
}
