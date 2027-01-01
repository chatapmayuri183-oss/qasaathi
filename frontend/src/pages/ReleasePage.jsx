import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../App.jsx';
import CopyLink from '../components/CopyLink.jsx';
import Readiness, { verdictOf } from '../components/Readiness.jsx';
import { Bars } from '../components/Bars.jsx';
import { Async, Badge, Field, Modal, formData, useLoad, useUi } from '../components/ui.jsx';
import { api, dateOnly } from '../lib/api.js';

/** Is one release safe to ship: the rules, the results, the decision, and a read-only link for managers. */
export default function ReleasePage() {
  const { id } = useParams();
  const { project, owner, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const url = `/projects/${project.id}/releases/${id}`;
  const state = useLoad(url);
  const [open, setOpen] = useState(null); // 'rules', 'decision' or 'share'
  const act = async (path, options, message, close = true) => {
    try { await api(`${url}${path}`, options); await state.reload(); if (message) toast(message); if (close) setOpen(null); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const saveRules = (e) => {
    const f = formData(e);
    const number = (k) => (f[k] === '' || f[k] === undefined ? null : Number(f[k]));
    act('/rules', { method: 'PUT', body: { executed: number('executed'), passRate: number('passRate'), maxCritical: number('maxCritical'), maxHigh: number('maxHigh'), coverage: number('coverage'), p0Passed: f.p0Passed === 'on' } }, 'Rules saved');
  };

  return (
    <Async state={state}>{(r) => (
      <>
        <Link className="link mb-1.5 inline-block text-sm" to="/releases">← All releases</Link>
        <div className="flex flex-wrap items-start gap-2">
          <div className="mr-auto min-w-0"><h1 className="page-title break-words">Release {r.release.name}</h1>
            <p className="flex flex-wrap items-center gap-2 text-sm text-2"><Badge value={r.release.status} />{r.release.targetDate && `planned for ${dateOnly(r.release.targetDate)}`}</p></div>
          {!readOnly && <button className="btn-primary" onClick={() => setOpen('decision')}>{r.decision ? 'Change decision' : 'Decide'}</button>}
          {owner && !readOnly && <button className="btn" onClick={() => setOpen('rules')}>Rules</button>}
          {owner && !readOnly && <button className="btn" onClick={() => setOpen('share')}>Share</button>}
        </div>
        <Readiness data={r} linkTo={(type, code) => <Link className="link" to={`/${type}/${code}`}>{code}</Link>} />

        <Progress url={`${url}/progress`} release={r.release} />

        {open === 'rules' && (
          <Modal title={`What release ${r.release.name} needs`} onClose={() => setOpen(null)}>
            <form onSubmit={saveRules} className="grid gap-3 text-sm sm:grid-cols-2">
              <p className="text-2 sm:col-span-2">Leave a box empty to switch that rule off.</p>
              <Field name="executed" label="Tests with a result, at least (%)" type="number" min={0} max={100} defaultValue={r.rules.executed ?? ''} />
              <Field name="passRate" label="Tests passed, at least (%)" type="number" min={0} max={100} defaultValue={r.rules.passRate ?? ''} />
              <Field name="maxCritical" label="Open critical bugs, at most" type="number" min={0} max={1000} defaultValue={r.rules.maxCritical ?? ''} />
              <Field name="maxHigh" label="Open high severity bugs, at most" type="number" min={0} max={1000} defaultValue={r.rules.maxHigh ?? ''} />
              <Field name="coverage" label="Requirements with tests, at least (%)" type="number" min={0} max={100} defaultValue={r.rules.coverage ?? ''} />
              <label className="flex items-center gap-2 self-end py-2"><input type="checkbox" name="p0Passed" defaultChecked={r.rules.p0Passed} />Every P0 test must pass</label>
              <div className="text-right sm:col-span-2"><button className="btn-primary">Save rules</button></div>
            </form>
          </Modal>
        )}
        {open === 'decision' && (
          <Modal title={`Decide on release ${r.release.name}`} onClose={() => setOpen(null)}>
            <form onSubmit={(e) => { const f = formData(e); act('/decision', { method: 'PUT', body: { decision: f.decision, note: f.note } }, 'Decision saved'); }} className="grid gap-3 text-sm">
              <p>The checks say: <b>{verdictOf(r)}</b>. A person makes the final decision, and it is kept here with your name and the date.</p>
              <Field name="decision" label="Decision" options={[{ value: 'GO', label: 'Ship it' }, { value: 'NO_GO', label: 'Do not ship' }]} defaultValue={r.decision || (r.ready ? 'GO' : 'NO_GO')} />
              <Field name="note" label="Reason (people with the shared link can read it)" as="textarea" maxLength={2000} defaultValue={r.decisionNote} />
              <div className="flex justify-end gap-2">{r.decision && <button type="button" className="btn" onClick={() => act('/decision', { method: 'PUT', body: { decision: null } }, 'Decision taken back')}>Take back the decision</button>}<button className="btn-primary">Save decision</button></div>
            </form>
          </Modal>
        )}
        {open === 'share' && (
          <Modal title="Share this page" onClose={() => setOpen(null)}>
            <div className="space-y-3 text-sm">
              <p>Anyone with the link can see this page without an account: the checks, results, bug titles and your decision note. They cannot change anything, open the project, or see names and email addresses.</p>
              {r.shareToken ? <>
                <input className="input font-mono !text-xs" readOnly aria-label="Read-only link" value={`${window.location.origin}/share/releases/${r.shareToken}`} onFocus={(e) => e.target.select()} />
                <div className="flex flex-wrap gap-2"><CopyLink path={`/share/releases/${r.shareToken}`} /><button className="btn-danger btn-sm ml-auto" onClick={async () => (await confirm('Switch the link off? People who have it can no longer open the page.', 'Switch off')) && act('/share', { method: 'DELETE' }, 'The link no longer works', false)}>Switch the link off</button></div>
              </> : <button className="btn-primary" onClick={() => act('/share', { method: 'POST' }, 'Link created', false)}>Create a read-only link</button>}
            </div>
          </Modal>
        )}
      </>
    )}</Async>
  );
}

/** Testing of this release over time: what was done by the end of each day, and what is left. */
function Progress({ url, release }) {
  const state = useLoad(url);
  return (
    <section className="card !p-5" aria-label="Progress day by day">
      <h2 className="text-base font-semibold">Progress day by day</h2>
      <Async state={state}>{({ days, left, perDay, late }) => (!days.length ? <p className="text-sm text-2">The chart starts with the first test run of this release.</p> : <>
        <p className="mb-3 text-sm text-2">{left === 0 ? 'Every test has a result.' : `${left} ${left === 1 ? 'test is' : 'tests are'} left.${perDay ? ` To finish by ${dateOnly(release.targetDate)}, run ${perDay} a day, today included.` : late ? ` The planned date, ${dateOnly(release.targetDate)}, has passed.` : ''}`}</p>
        <Bars data={days.map((d) => ({ ...d, name: d.date.slice(5) }))} keys={['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN']} />
      </>)}</Async>
    </section>
  );
}
