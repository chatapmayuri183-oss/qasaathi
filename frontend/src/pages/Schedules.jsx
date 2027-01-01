import { useState } from 'react';
import { Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { suiteOptions } from '../components/Suites.jsx';
import { api, dateTime } from '../lib/api.js';
import { Async, Field, Modal, ModuleTitle, RowMenu, formData, useLoad, useUi } from '../components/ui.jsx';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const KINDS = { TEST_RUN: 'Start a new test run', COLLECTION: 'Run an API collection', SCRIPT: 'Run an automation script' };
const RESULT = { PASSED: ['Passed', 'tone-pass'], FAILED: ['Failed', 'tone-fail'], ERROR: ['Did not start', 'tone-fail'], STARTED: ['Started', 'tone-info'] };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const daysText = (d) => (d.length === 7 ? 'Every day' : d.join() === '1,2,3,4,5' ? 'Monday to Friday' : DAYS.filter(([n]) => d.includes(n)).map(([, t]) => t).join(', '));

export default function Schedules() {
  const { project, readOnly, owner, user } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}`;
  const state = useLoad(`${base}/schedules`);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(null);
  const act = async (path, options, message) => {
    try { await api(`${base}/schedules${path}`, options); await state.reload(); if (message) toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const runNow = async (s) => { setBusy(s.id); await act(`/${s.id}/run`, { method: 'POST' }, `${s.name} started`); setBusy(null); };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2"><ModuleTitle className="mr-auto">Schedules</ModuleTitle>{!readOnly && <button className="btn-primary" onClick={() => setEditing({})}>New schedule</button>}</div>
      <p className="max-w-3xl text-sm text-2">Let tests start by themselves on the days you choose. You get a message when a scheduled run fails.{window.location.hostname !== 'localhost' && ' This free website rests while nobody uses it. A run that was missed starts as soon as someone opens QASaathi.'}</p>
      {window.location.hostname === 'localhost' && <p className="max-w-3xl text-sm text-2">On your own computer, schedules run only while QASaathi is running. A missed run starts the next time you start it.</p>}
      <Async state={state} isEmpty={(d) => !d.length} empty="No schedules yet. Add one to run your API tests every night, or to start a smoke run every Monday.">{(list) => (
        <div className="grid gap-3 lg:grid-cols-2">{list.map((s) => {
          const mine = !readOnly && (owner || s.createdBy.id === user.id);
          const [text, tone] = RESULT[s.lastResult] || [];
          return (
            <article key={s.id} className="card space-y-2 text-sm">
              <div className="flex items-start gap-2"><h2 className="mr-auto min-w-0 break-words text-base font-semibold">{s.name}</h2>{!s.enabled && <span className="tag tone-neutral">Paused</span>}
                {mine && <RowMenu label={s.name} items={[
                  { label: s.enabled ? 'Pause' : 'Continue', icon: s.enabled ? Pause : Play, onClick: () => act(`/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } }, s.enabled ? 'Schedule paused' : 'Schedule continues') },
                  { label: 'Change', icon: Pencil, onClick: () => setEditing(s) },
                  { label: 'Delete', icon: Trash2, danger: true, onClick: async () => (await confirm(`Delete the schedule “${s.name}”? Its earlier results are kept.`, 'Delete')) && act(`/${s.id}`, { method: 'DELETE' }, 'Schedule deleted') },
                ]} />}</div>
              <p>{KINDS[s.kind]}{s.target.collection && <>: <b>{s.target.collection}</b></>}</p>
              <p className="text-2">{daysText(s.days)} at {s.time} ({s.timezone.replace(/_/g, ' ')}){s.enabled && s.nextRunAt && `. Next: ${dateTime(s.nextRunAt)}`}</p>
              {s.lastRunAt && <p className="flex flex-wrap items-center gap-2">{text && <span className={`tag ${tone}`}>{text}</span>}<span>{s.lastMessage}</span><span className="text-xs text-2">{dateTime(s.lastRunAt)}</span></p>}
              <div className="flex flex-wrap items-center gap-2"><span className="mr-auto text-xs text-2">Made by {s.createdBy.name}</span>{mine && <button className="btn btn-sm" disabled={busy === s.id} onClick={() => runNow(s)}>{busy === s.id ? 'Running…' : 'Run now'}</button>}</div>
            </article>
          );
        })}</div>
      )}</Async>
      {editing && <ScheduleForm base={base} schedule={editing} onClose={() => setEditing(null)} onSave={async (body) => { if (await act(editing.id ? `/${editing.id}` : '', { method: editing.id ? 'PATCH' : 'POST', body }, 'Schedule saved')) setEditing(null); }} />}
    </>
  );
}

function ScheduleForm({ base, schedule: s, onClose, onSave }) {
  const { user } = useApp();
  const { toast } = useUi();
  const [kind, setKind] = useState(s.kind || 'TEST_RUN');
  const [days, setDays] = useState(s.days || [1, 2, 3, 4, 5]);
  const detail = useLoad(base);
  const saved = useLoad(`${base}/api-tests/saved`);
  const environments = useLoad(`${base}/api-tests/environments`);
  const scripts = useLoad(`${base}/automation/scripts`);
  const status = useLoad(`${base}/automation/status`);
  const releases = useLoad(`${base}/releases`);
  const ready = [detail, saved, environments, scripts, status, releases].every((x) => x.data || x.error);
  const collections = [...new Set((saved.data || []).map((r) => r.collection))];
  const canScript = status.data?.enabled && status.data.canRun;
  const mine = !s.id || s.createdBy.id === user.id; // it runs with the rights of the person who made it
  const t = s.target || {};
  const option = (list, text) => [{ value: '', label: text }, ...(list || []).map((x) => ({ value: x.id, label: x.name }))];
  const submit = (e) => {
    const { suiteId, priority, assigneeId, releaseId, collection, environmentId, scriptId, ...body } = formData(e);
    if (!days.length) { toast('Choose at least one day', 'error'); return; }
    const select = suiteId || priority ? { mode: 'filter', ...(suiteId && { suiteId }), ...(priority && { priorities: priority.split(',') }) } : { mode: 'all' };
    const target = kind === 'TEST_RUN' ? { select, assigneeId, releaseId } : kind === 'COLLECTION' ? { collection, environmentId } : { scriptId };
    onSave({ name: body.name, time: body.time, timezone: s.timezone || zone, days, ...(mine && { kind, target }) });
  };
  return (
    <Modal title={s.id ? `Change “${s.name}”` : 'New schedule'} onClose={onClose}>
      {!ready ? <p className="text-sm text-2">Loading…</p> : <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2"><Field name="name" label="Name" required minLength={3} maxLength={100} placeholder="for example Nightly API tests" defaultValue={s.name} /></div>
        {mine ? <>
          <Field name="kind" label="What should happen?" value={kind} onChange={(e) => setKind(e.target.value)} options={Object.entries(KINDS).filter(([k]) => k !== 'SCRIPT' || canScript || s.kind === 'SCRIPT').map(([value, label]) => ({ value, label }))} />
          {kind === 'COLLECTION' && (collections.length === 0 ? <p className="self-end pb-2 text-2">Save a request under API Testing first.</p> : <>
            <Field name="collection" label="Collection" required options={collections.map((c) => ({ value: c, label: c }))} defaultValue={t.collection} />
            <Field name="environmentId" label="API environment" options={option(environments.data, 'None')} defaultValue={t.environmentId || ''} /></>)}
          {kind === 'SCRIPT' && <Field name="scriptId" label="Script" required options={option(scripts.data, 'Choose a script')} defaultValue={t.scriptId || ''} />}
          {kind === 'TEST_RUN' && <>
            <Field name="suiteId" label="Test cases from" options={[{ value: '', label: 'All suites' }, ...suiteOptions(detail.data?.suites)]} defaultValue={t.select?.suiteId || ''} />
            <Field name="priority" label="Priority" options={[{ value: '', label: 'All priorities' }, { value: 'P0', label: 'P0 only' }, { value: 'P0,P1', label: 'P0 and P1' }]} defaultValue={t.select?.priorities?.join() || ''} />
            <Field name="assigneeId" label="Assign to" options={option(detail.data?.members, 'Nobody yet')} defaultValue={t.assigneeId || ''} />
            <Field name="releaseId" label="Release" options={option(releases.data?.filter((r) => !['RELEASED', 'CANCELLED'].includes(r.status) || r.id === t.releaseId), 'No release')} defaultValue={t.releaseId || ''} /></>}
        </> : <p className="text-2 sm:col-span-2">Only {s.createdBy.name} can change what this schedule runs. You can change its name and time.</p>}
        <fieldset className="sm:col-span-2"><legend className="label-text mb-1">On these days</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{DAYS.map(([n, text]) => <label key={n} className="flex items-center gap-1.5"><input type="checkbox" checked={days.includes(n)} onChange={() => setDays(days.includes(n) ? days.filter((d) => d !== n) : [...days, n].sort())} />{text}</label>)}</div></fieldset>
        <Field name="time" label={`Time (${(s.timezone || zone).replace(/_/g, ' ')})`} type="time" required defaultValue={s.time || '09:00'} />
        <div className="text-right sm:col-span-2"><button className="btn-primary" disabled={kind === 'COLLECTION' && mine && !collections.length}>Save schedule</button></div>
      </form>}
    </Modal>
  );
}
