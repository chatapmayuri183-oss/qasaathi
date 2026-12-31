import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { splitSteps } from '../lib/importCases.js';

const SHARED = '@shared:';
const blank = { action: '', expected: '' };
const parse = (text) => { try { const rows = JSON.parse(text); return Array.isArray(rows) && rows.length ? rows : [blank]; } catch { return [blank]; } };
/** What the form sends: steps without text are left out, and each expected result stays with its step. */
export const readSteps = (value) => {
  const rows = parse(value).map((r) => ({ action: r.action.trim(), expected: r.expected.trim() })).filter((r) => r.action);
  return { steps: rows.map((r) => r.action), stepExpected: rows.map((r) => r.expected) };
};

/** Test steps, each with its own expected result. Pasting a list makes one step per line. The value travels in the form field `name`. */
export default function StepsEditor({ name = 'steps', steps = [], expected = [], shared = [] }) {
  const [first] = useState(() => (steps.length ? steps.map((action, i) => ({ action, expected: expected[i] || '' })) : [blank]));
  const [rows, setRows] = useState(first);
  const field = useRef(null);
  const list = useRef(null);
  const focus = useRef(null);
  // An unsaved draft was put back into the hidden field: show it.
  useEffect(() => {
    const el = field.current;
    const onRestore = () => setRows(parse(el.value));
    el.addEventListener('draft-restored', onRestore);
    return () => el.removeEventListener('draft-restored', onRestore);
  }, []);
  useEffect(() => { if (focus.current !== null) { list.current.querySelectorAll('textarea[data-action]')[focus.current]?.focus(); focus.current = null; } }, [rows]);

  const set = (i, patch) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const add = (at) => { focus.current = at; setRows([...rows.slice(0, at), blank, ...rows.slice(at)]); };
  const remove = (i) => setRows(rows.length === 1 ? [blank] : rows.filter((_, n) => n !== i));
  const move = (i, by) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; setRows(next); };
  const paste = (i) => (e) => {
    const lines = splitSteps(e.clipboardData.getData('text'));
    if (lines.length < 2 || rows[i].action) return;
    e.preventDefault();
    focus.current = i + lines.length - 1;
    setRows([...rows.slice(0, i), ...lines.map((action) => ({ action: action.slice(0, 1000), expected: '' })), ...rows.slice(i + 1)]);
  };
  const insert = (id) => setRows([...rows.filter((r, i) => i < rows.length - 1 || r.action.trim() || r.expected.trim()), { action: SHARED + id, expected: '' }]);
  const button = 'btn-ghost btn-sm !px-1.5';
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="label-text mb-1 text-sm">Test steps</legend>
      <textarea ref={field} name={name} className="hidden" tabIndex={-1} aria-hidden="true" readOnly value={JSON.stringify(rows)} data-initial={JSON.stringify(first)} />
      <ol ref={list} className="space-y-2">{rows.map((r, i) => (
        <li key={i} className="grid items-start gap-2 max-sm:border-b max-sm:border-theme max-sm:pb-2 sm:grid-cols-[1.25rem_1fr_1fr_auto]">
          <span className="pt-2 text-sm text-2" aria-hidden="true">{i + 1}.</span>
          {r.action.startsWith(SHARED) ? <SharedRow found={shared.find((s) => SHARED + s.id === r.action)} /> : <><textarea data-action rows={1} maxLength={1000} className="input field-sizing-content" aria-label={`Step ${i + 1}`} placeholder="What to do" value={r.action} onChange={(e) => set(i, { action: e.target.value })} onPaste={paste(i)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(i + 1); } }} />
          <textarea rows={1} maxLength={1000} className="input field-sizing-content" aria-label={`Expected result of step ${i + 1}`} placeholder="What should happen (optional)" value={r.expected} onChange={(e) => set(i, { expected: e.target.value })} /></>}
          <span className="flex"><button type="button" className={button} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move step ${i + 1} up`}><ArrowUp size={15} /></button>
            <button type="button" className={button} disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move step ${i + 1} down`}><ArrowDown size={15} /></button>
            <button type="button" className={button} onClick={() => remove(i)} aria-label={`Remove step ${i + 1}`}><X size={15} /></button></span>
        </li>
      ))}</ol>
      <div className="mt-2 flex flex-wrap items-center gap-3"><button type="button" className="btn btn-sm" disabled={rows.length >= 50} onClick={() => add(rows.length)}><Plus size={14} />Add step</button>
        {shared.length > 0 && <select className="input !w-auto !py-1.5" aria-label="Add shared steps" value="" disabled={rows.length >= 50} onChange={(e) => insert(e.target.value)}><option value="" disabled>Add shared steps…</option>{shared.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        <span className="text-xs text-2">Enter adds the next step. You can paste a whole list into an empty step.</span></div>
    </fieldset>
  );
}

/** A place in the test where shared steps are used. They are changed under "Shared steps", not here. */
const SharedRow = ({ found }) => (
  <div className="tile sm:col-span-2"><p className="text-sm"><b>{found?.name || 'Shared steps'}</b> <span className="text-xs text-2">shared steps</span></p>
    <ol className="list-decimal pl-5 text-xs text-2">{found?.steps.map((t, i) => <li key={i}>{t}</li>)}</ol></div>
);
