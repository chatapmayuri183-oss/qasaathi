import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Paperclip, Pause, Pencil, Play, Square, Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import EnvironmentField from '../components/EnvironmentField.jsx';
import { ACCEPT, fileNameOf } from '../components/Attachments.jsx';
import CopyLink from '../components/CopyLink.jsx';
import StepsEditor, { readSteps } from '../components/StepsEditor.jsx';
import { api, upload, dateTime } from '../lib/api.js';
import { Async, Badge, Field, Modal, ModuleTitle, RowMenu, formData, useLoad, useUi } from '../components/ui.jsx';

const KINDS = [{ value: 'NOTE', label: 'Note' }, { value: 'PROBLEM', label: 'Problem' }, { value: 'QUESTION', label: 'Question' }, { value: 'IDEA', label: 'Idea' }];
const TONE = { NOTE: 'tone-neutral', PROBLEM: 'tone-fail', QUESTION: 'tone-warn', IDEA: 'tone-info' };
const clock = (sec) => { const p = (n) => String(n).padStart(2, '0'); const h = Math.floor(sec / 3600); return `${h ? `${h}:` : ''}${p(Math.floor((sec % 3600) / 60))}:${p(sec % 60)}`; };
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const StateTag = ({ s }) => <span className={`tag ${{ RUNNING: 'tone-info', PAUSED: 'tone-warn', DONE: 'tone-pass' }[s.state]}`}>{{ RUNNING: 'Running', PAUSED: 'Paused', DONE: 'Finished' }[s.state]}</span>;

export default function Sessions() {
  const { code } = useParams();
  return code ? <SessionPage key={code} code={code} /> : <SessionList />;
}

const SessionFields = ({ s = {}, releases }) => (
  <>
    <div className="sm:col-span-2"><Field name="charter" label="What do you want to find out?" as="textarea" rows={2} required minLength={3} maxLength={500} placeholder="for example Look for ways to pay a wrong amount with coupons" defaultValue={s.charter} /></div>
    <Field name="area" label="Area" maxLength={100} placeholder="for example Checkout" defaultValue={s.area} />
    <Field name="minutes" label="Planned minutes" type="number" min={5} max={480} required defaultValue={s.minutes || 60} />
    <Field name="build" label="Build or version" maxLength={100} defaultValue={s.build} />
    <EnvironmentField defaultValue={s.environment} />
    <Field name="releaseId" label="Release" options={[{ value: '', label: 'No release' }, ...(releases || []).map((r) => ({ value: r.id, label: r.name }))]} defaultValue={s.release?.id || ''} />
  </>
);

function SessionList() {
  const { project, readOnly } = useApp();
  const { toast } = useUi();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const state = useLoad(`${base}/sessions`);
  const releases = useLoad(`${base}/releases`);
  const [creating, setCreating] = useState(false);
  const create = async (e) => {
    try { const s = await api(`${base}/sessions`, { method: 'POST', body: formData(e) }); navigate(`/sessions/${s.code}`); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2"><ModuleTitle className="mr-auto">Exploratory Sessions</ModuleTitle>{!readOnly && <button className="btn-primary" onClick={() => setCreating(true)}>Start a session</button>}</div>
      <p className="max-w-3xl text-sm text-2">Exploratory testing means testing without written steps: you follow a question, watch the time, and note what you see. Notes turn into bugs and test cases with one click.</p>
      <Async state={state} isEmpty={(d) => !d.length} empty="No sessions yet. Start one, write down what you want to find out, and test.">{(list) => (
        <div className="grid gap-3 lg:grid-cols-2">{list.map((s) => (
          <article key={s.id} className="card space-y-2 text-sm">
            <div className="flex items-start justify-between gap-2"><h2 className="min-w-0 text-base font-semibold"><Link className="link break-words" to={`/sessions/${s.code}`}>{s.charter}</Link></h2><StateTag s={s} /></div>
            <p className="text-xs text-2">{[s.code, s.area, s.release && `release ${s.release.name}`, s.build && `build ${s.build}`].filter(Boolean).join(' · ')}</p>
            <p>{Math.round(s.elapsedSec / 60)} of {s.minutes} min · {count(s.notes, 'note')} · {count(s.bugs, 'bug')} · {count(s.cases, 'test case')}</p>
            <p className="text-xs text-2">{s.createdBy.name}, {dateTime(s.createdAt)}</p>
          </article>
        ))}</div>
      )}</Async>
      {creating && <Modal title="Start an exploratory session" draft={`session-new-${project.id}`} onClose={() => setCreating(false)}>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2"><SessionFields s={{ environment: project.environment }} releases={releases.data} /><div className="text-right sm:col-span-2"><button className="btn-primary">Start the timer</button></div></form></Modal>}
    </>
  );
}

function Timer({ s }) {
  const [now, setNow] = useState(s.elapsedSec);
  useEffect(() => {
    const from = Date.now();
    setNow(s.elapsedSec);
    if (s.state !== 'RUNNING') return undefined;
    const t = setInterval(() => setNow(s.elapsedSec + Math.round((Date.now() - from) / 1000)), 1000);
    return () => clearInterval(t);
  }, [s]);
  const over = now > s.minutes * 60;
  return <div><p className={`text-2xl font-semibold tabular-nums ${over ? 'text-warn' : ''}`} role="timer">{clock(now)}</p><p className="text-xs text-2">{over ? `${clock(now - s.minutes * 60)} over the planned ${s.minutes} minutes` : `of ${s.minutes} planned minutes`}</p></div>;
}

function SessionPage({ code }) {
  const { project, readOnly, owner, user, bugsReadOnly } = useApp();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const url = `${base}/sessions/${code}`;
  const state = useLoad(url);
  const releases = useLoad(`${base}/releases`);
  const [kind, setKind] = useState('NOTE');
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null); // { what: 'bug' | 'case' | 'note' | 'session', note }
  const box = useRef(null);
  const s = state.data;
  const mine = s && !readOnly && (s.createdBy.id === user.id || owner);

  const act = async (path, options, message) => {
    try { await api(`${url}${path}`, options); await state.reload(); if (message) toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const go = (next, message) => act('/state', { method: 'POST', body: { state: next } }, message);
  const add = async (e) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const note = await api(`${url}/notes`, { method: 'POST', body: { kind, text } });
      for (const f of files) { try { await upload(`${url}/notes/${note.id}/files`, f, fileNameOf(f)); } catch (err) { toast(err.message, 'error'); } }
      setText(''); setFiles([]); setKind('NOTE');
      await state.reload();
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
    box.current?.focus();
  };
  const send = (path, method, read, message) => async (e) => { if (await act(path, { method, body: read(formData(e)) }, message)) setForm(null); };
  const same = (body) => body;

  return (
    <Async state={state}>{() => (
      <>
        <Link className="link mb-1.5 inline-block text-sm" to="/sessions">← All exploratory sessions</Link>
        <div className="flex flex-wrap items-start gap-2">
          <div className="mr-auto min-w-0 max-w-3xl"><h1 className="page-title break-words">{s.charter}</h1>
            <p className="flex flex-wrap items-center gap-2 text-sm text-2"><StateTag s={s} />{[s.code, s.area, s.release && `release ${s.release.name}`, s.build && `build ${s.build}`, s.environment, s.createdBy.name].filter(Boolean).join(' · ')}</p></div>
          <CopyLink path={`/sessions/${s.code}`} />
          {mine && <RowMenu label={s.code} items={[{ label: 'Change details', icon: Pencil, onClick: () => setForm({ what: 'session' }) },
            owner && { label: 'Delete session', icon: Trash2, danger: true, onClick: async () => { if (await confirm(`Delete ${s.code} and its notes for good? Bugs and test cases made from it are kept.`, 'Delete')) { try { await api(url, { method: 'DELETE' }); toast(`${s.code} deleted`); navigate('/sessions'); } catch (err) { toast(err.message, 'error'); } } } }]} />}
        </div>
        <section className="card flex flex-wrap items-center gap-4" aria-label="Time"><div className="mr-auto"><Timer s={s} /></div>
          {mine && <div className="flex flex-wrap gap-2">
            {s.state === 'RUNNING' && <button className="btn" onClick={() => go('PAUSED')}><Pause size={15} />Pause</button>}
            {s.state !== 'RUNNING' && <button className="btn" onClick={() => go('RUNNING')}><Play size={15} />{s.state === 'DONE' ? 'Continue session' : 'Continue'}</button>}
            {s.state !== 'DONE' && <button className="btn-primary" onClick={() => go('DONE', 'Session finished')}><Square size={14} />Finish session</button>}</div>}</section>
        {!readOnly && s.state !== 'DONE' && (
          <form onSubmit={add} className="card space-y-3 text-sm" aria-label="New note" onPaste={(e) => { const pasted = [...e.clipboardData.files]; if (pasted.length) { e.preventDefault(); setFiles((f) => [...f, ...pasted].slice(0, 10)); } }}>
            <div className="seg-group" role="radiogroup" aria-label="Kind of note">{KINDS.map((k) => <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} className={kind === k.value ? 'seg-on' : 'seg'} onClick={() => { setKind(k.value); box.current?.focus(); }}>{k.label}</button>)}</div>
            <textarea ref={box} className="input" rows={2} maxLength={5000} aria-label="What did you see?" placeholder="What did you see? Enter saves, Shift+Enter starts a new line." value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} />
            <div className="flex flex-wrap items-center gap-2 text-xs text-2"><label className="btn btn-sm cursor-pointer"><Paperclip size={14} />Add screenshots<input type="file" multiple className="sr-only" aria-label="Add screenshots" accept={ACCEPT} onChange={(e) => { const chosen = [...e.target.files]; e.target.value = ''; setFiles((f) => [...f, ...chosen].slice(0, 10)); }} /></label>
              {files.length === 0 ? <span>or press Ctrl+V to paste one</span> : files.map((f, i) => <span key={i} className="tag tone-neutral">{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>✕</button></span>)}
              <button className="btn-primary ml-auto" disabled={busy || !text.trim()}>Add note</button></div>
          </form>
        )}
        <section className="card space-y-3 text-sm" aria-label="Notes"><h2 className="text-base font-semibold">Notes ({s.notes.length})</h2>
          {s.notes.length === 0 && <p className="text-2">Nothing noted yet.</p>}
          <ol className="space-y-3">{s.notes.map((n) => (
            <li key={n.id} className="tile space-y-2"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-2">{clock(n.atSec)}</span><span className={`tag ${TONE[n.kind]}`}>{KINDS.find((k) => k.value === n.kind).label}</span><span className="mr-auto text-xs text-2">{n.user.name}</span>
              {!readOnly && <div className="flex items-center gap-2 empty:hidden max-sm:w-full">{!bugsReadOnly && !n.bug && <button className="btn btn-sm" onClick={() => setForm({ what: 'bug', note: n })}>Report bug</button>}
              {!n.testCase && <button className="btn btn-sm" onClick={() => setForm({ what: 'case', note: n })}>Make test case</button>}
              {(n.userId === user.id || owner) && <RowMenu label="this note" items={[{ label: 'Change', icon: Pencil, onClick: () => setForm({ what: 'note', note: n }) }, { label: 'Delete', icon: Trash2, danger: true, onClick: async () => (await confirm('Delete this note and its files?', 'Delete')) && act(`/notes/${n.id}`, { method: 'DELETE' }, 'Note deleted') }]} />}</div>}</div>
              <p className="break-words whitespace-pre-wrap">{n.text}</p>
              {n.files.length > 0 && <div className="flex flex-wrap gap-2">{n.files.map((f) => <a key={f.id} href={`/api${url}/notes/${n.id}/files/${f.id}`} target="_blank" rel="noreferrer" className="link text-xs">{f.mimeType.startsWith('image/') ? <img src={`/api${url}/notes/${n.id}/files/${f.id}`} alt={f.fileName} className="h-24 rounded border border-theme object-cover" /> : f.fileName}</a>)}</div>}
              {n.bug && <p className="flex flex-wrap items-center gap-2"><Badge value={n.bug.status} /><Link className="link" to={`/bugs/${n.bug.code}`}>{n.bug.code}</Link>{n.bug.title}</p>}
              {n.testCase && <p><Link className="link" to={`/test-cases/${n.testCase.code}`}>{n.testCase.code}</Link> {n.testCase.title}</p>}</li>
          ))}</ol></section>
        <section className="card space-y-2 text-sm" aria-label="Summary"><h2 className="text-base font-semibold">What did you learn?</h2>
          {mine ? <form onSubmit={(e) => act('', { method: 'PATCH', body: formData(e) }, 'Summary saved')} className="space-y-2"><textarea name="summary" className="input" rows={3} maxLength={5000} aria-label="Summary" placeholder="What was tested, what was not, and what worries you" defaultValue={s.summary} /><div className="text-right"><button className="btn">Save summary</button></div></form>
            : <p className="whitespace-pre-wrap">{s.summary || 'No summary yet.'}</p>}</section>

        {form?.what === 'bug' && <Modal title="Report a bug from this note" onClose={() => setForm(null)}><form className="grid gap-3 sm:grid-cols-2" onSubmit={send(`/notes/${form.note.id}/bug`, 'POST', same, 'Bug reported')}>
          <div className="sm:col-span-2"><Field name="title" label="Title" required minLength={3} maxLength={200} defaultValue={form.note.text.split('\n')[0].slice(0, 200)} /></div>
          <Field name="severity" label="Severity" options={['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']} defaultValue="MEDIUM" /><Field name="priority" label="Priority" options={['P0', 'P1', 'P2', 'P3'].map((p) => ({ value: p, label: p }))} defaultValue="P2" />
          <div className="sm:col-span-2"><Field name="steps" label="Steps to reproduce" as="textarea" /></div>
          <Field name="expectedResult" label="Expected result" as="textarea" /><Field name="actualResult" label="Actual result" as="textarea" defaultValue={form.note.text} />
          <input type="hidden" name="description" value={`Found in exploratory session ${s.code}${s.build ? `, build ${s.build}` : ''}`} />
          <div className="flex items-center justify-between gap-2 sm:col-span-2"><span className="text-xs text-2">{form.note.files.length > 0 && 'The files of this note are attached to the bug.'}</span><button className="btn-primary">Submit bug</button></div></form></Modal>}
        {form?.what === 'case' && <Modal title="Make a test case from this note" onClose={() => setForm(null)}><form className="grid gap-3" onSubmit={send(`/notes/${form.note.id}/test-case`, 'POST', (b) => ({ title: b.title, expectedResult: b.expectedResult, steps: readSteps(b.steps).steps }), 'Test case saved')}>
          <Field name="title" label="Title" required minLength={3} maxLength={200} defaultValue={form.note.text.split('\n')[0].slice(0, 200)} /><StepsEditor /><Field name="expectedResult" label="Expected result" as="textarea" required /><div className="text-right"><button className="btn-primary">Save test case</button></div></form></Modal>}
        {form?.what === 'note' && <Modal title="Change note" onClose={() => setForm(null)}><form className="grid gap-3" onSubmit={send(`/notes/${form.note.id}`, 'PATCH', same, 'Note saved')}><Field name="kind" label="Kind" options={KINDS} defaultValue={form.note.kind} /><Field name="text" label="Note" as="textarea" required maxLength={5000} defaultValue={form.note.text} /><div className="text-right"><button className="btn-primary">Save note</button></div></form></Modal>}
        {form?.what === 'session' && <Modal title={`Change ${s.code}`} onClose={() => setForm(null)}><form className="grid gap-3 sm:grid-cols-2" onSubmit={send('', 'PATCH', same, 'Session saved')}><SessionFields s={s} releases={releases.data} /><div className="text-right sm:col-span-2"><button className="btn-primary">Save session</button></div></form></Modal>}
      </>
    )}</Async>
  );
}
