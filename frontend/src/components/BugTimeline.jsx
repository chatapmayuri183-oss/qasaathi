import { useRef, useState } from 'react';
import { api, label, dateTime } from '../lib/api.js';
import { useUi } from './ui.jsx';

const FIELD = { title: 'title', status: 'status', resolution: 'reason for closing', severity: 'severity', priority: 'priority', module: 'module', environment: 'environment', assignee: 'assignee', description: 'description', steps: 'steps to reproduce', expectedResult: 'expected result', actualResult: 'actual result' };
const LONG = ['description', 'steps', 'expectedResult', 'actualResult'];
const PLAIN = ['title', 'module', 'environment', 'assignee', 'priority'];
const value = (field, v) => (v ? (PLAIN.includes(field) ? v : label(v)) : field === 'assignee' ? 'nobody' : 'empty');
const eventText = (e) => {
  if (e.field === 'jira') return e.to ? `linked Jira issue ${e.to}` : `unlinked Jira issue ${e.from}`;
  if (e.field === 'archived') return e.to ? 'archived this bug' : 'restored this bug';
  if (e.field === 'foundBy') return e.to === 'CUSTOMER' ? 'marked this bug as found by a customer' : 'marked this bug as found by testing';
  if (e.field === 'missedReason') return 'recorded why testing missed it';
  if (LONG.includes(e.field)) return `changed the ${FIELD[e.field]}`;
  return <>changed the {FIELD[e.field] || e.field} from <b>{value(e.field, e.from)}</b> to <b>{value(e.field, e.to)}</b></>;
};
const when = (v) => dateTime(v);

/** Comments and changes of a bug in one list, oldest first. */
export default function BugTimeline({ path, bug, members, readOnly, onChange }) {
  const [only, setOnly] = useState(false);
  const all = [...bug.comments.map((c) => ({ ...c, kind: 'comment' })), ...bug.events.map((e) => ({ ...e, kind: 'event' }))].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const shown = only ? all.filter((x) => x.kind === 'comment') : all;
  return (
    <section className="space-y-2" aria-label="Comments and history">
      <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Comments and history</h3>
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Comments only</label></div>
      <p className="text-xs text-2">Reported by {bug.createdBy.name} on {when(bug.createdAt)}</p>
      {only && shown.length === 0 && <p className="text-2">No comments yet.</p>}
      <ul className="space-y-2">{shown.map((x) => (x.kind === 'comment'
        ? <li key={x.id} className="tile"><p className="text-xs text-2"><b className="text-[color:var(--text)]">{x.author.name}</b> · {when(x.createdAt)}</p><p className="whitespace-pre-wrap break-words"><Mentions text={x.body} members={members} /></p></li>
        : <li key={x.id} className="px-3 text-xs text-2">{x.user.name} {eventText(x)} · {when(x.createdAt)}</li>
      ))}</ul>
      {!readOnly && <CommentBox path={path} members={members} onSaved={onChange} />}
    </section>
  );
}

/** Shows @Name in bold when it is a member of the project. */
function Mentions({ text, members }) {
  const names = members.map((m) => m.name).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!names.length) return text;
  return text.split(new RegExp(`(@(?:${names.join('|')}))`)).map((part, i) => (i % 2 ? <b key={i} className="text-brand">{part}</b> : part));
}

function CommentBox({ path, members, onSaved }) {
  const { toast } = useUi();
  const [text, setText] = useState('');
  const [asked, setAsked] = useState(null); // what was typed after "@", or null
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const found = asked === null ? [] : members.filter((m) => m.name.toLowerCase().includes(asked.toLowerCase())).slice(0, 6);

  const onChange = (e) => {
    setText(e.target.value);
    const typed = /(?:^|\s)@([^@\n]{0,30})$/.exec(e.target.value.slice(0, e.target.selectionStart));
    setAsked(typed ? typed[1] : null);
    setActive(0);
  };
  const pick = (m) => {
    const at = box.current.selectionStart;
    const start = text.slice(0, at).lastIndexOf('@');
    setText(`${text.slice(0, start)}@${m.name} ${text.slice(at)}`);
    setAsked(null);
    box.current.focus();
  };
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await api(`${path}/comments`, { method: 'POST', body: { body: text, mentions: members.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id) } });
      setText(''); setAsked(null); onSaved(); toast('Comment added');
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  };
  return (
    <form onSubmit={send} className="relative flex items-end gap-2">
      <textarea ref={box} name="comment" data-initial="" rows={1} maxLength={2000} className="input field-sizing-content" aria-label="Comment" placeholder="Add a comment. Type @ to mention someone" required value={text} onChange={onChange} onBlur={() => setTimeout(() => setAsked(null), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e);
          if (!found.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive((active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length); }
          if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(found[active]); }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAsked(null); }
        }} />
      <button className="btn" disabled={busy}>Comment</button>
      {found.length > 0 && (
        <ul role="listbox" aria-label="People to mention" className="popover absolute bottom-full left-0 z-20 mb-1 w-64">{found.map((m, i) => (
          <li key={m.id} role="option" aria-selected={i === active}><button type="button" className="w-full rounded-lg px-2.5 py-1.5 text-left text-sm" style={i === active ? { background: 'var(--nav-hover)' } : undefined} onMouseDown={(e) => { e.preventDefault(); pick(m); }}>{m.name}</button></li>
        ))}</ul>
      )}
    </form>
  );
}
