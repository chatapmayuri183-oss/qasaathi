import { useMemo, useState } from 'react';
import { ChevronRight, Folder, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, store } from '../lib/api.js';
import { Field, Modal, RowMenu, formData, useUi } from './ui.jsx';

/** Suites in folder order, each with its depth and the number of test cases inside it and below it. */
export function suiteTree(suites = []) {
  const children = (id) => suites.filter((s) => (s.parentId || null) === id).sort((a, b) => a.name.localeCompare(b.name));
  const walk = (id, depth) => children(id).flatMap((s) => {
    const below = walk(s.id, depth + 1);
    return [{ ...s, depth, hasChildren: below.length > 0, total: s._count.testCases + below.filter((b) => b.depth === depth + 1).reduce((n, b) => n + b.total, 0) }, ...below];
  });
  return walk(null, 0);
}
/** Options for a select box: "Shop / Cart". */
export const suiteOptions = (suites) => {
  const names = [];
  return suiteTree(suites).map((s) => { names.length = s.depth; names.push(s.name); return { value: s.id, label: names.join(' / ') }; });
};

/** The folder list beside the test cases. `value` is the chosen suite id, 'none' or ''. */
export default function Suites({ base, projectId, suites, total, value, onChange, onSaved, readOnly }) {
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState(null);
  const [closed, setClosed] = useState(() => new Set((store.get(`suites-closed-${projectId}`) || '').split(',').filter(Boolean)));
  const tree = useMemo(() => suiteTree(suites), [suites]);
  const inside = tree.filter((s) => s.depth === 0).reduce((n, s) => n + s.total, 0);
  const toggle = (id) => { const next = new Set(closed); if (!next.delete(id)) next.add(id); setClosed(next); store.set(`suites-closed-${projectId}`, [...next].join()); };
  let hideBelow = null;
  const visible = tree.filter((s) => {
    if (hideBelow !== null && s.depth > hideBelow) return false;
    hideBelow = closed.has(s.id) ? s.depth : null;
    return true;
  });

  const save = async (e) => {
    const body = formData(e);
    try { await api(`${base}/suites${editing.id ? `/${editing.id}` : ''}`, { method: editing.id ? 'PATCH' : 'POST', body: { name: body.name, parentId: body.parentId || null } }); setEditing(null); onSaved(); toast('Suite saved'); }
    catch (err) { toast(err.message, 'error'); }
  };
  const remove = async (s) => {
    if (!(await confirm(`Delete suite "${s.name}"? Its test cases and the suites inside it move one level up.`, 'Delete'))) return;
    try { await api(`${base}/suites/${s.id}`, { method: 'DELETE' }); if (value === s.id) onChange(''); onSaved(); toast('Suite deleted'); } catch (err) { toast(err.message, 'error'); }
  };
  // A suite cannot go into itself or into something below it.
  const below = (id) => { const at = tree.findIndex((s) => s.id === id); const out = new Set([id]); for (let i = at + 1; at >= 0 && tree[i]?.depth > tree[at].depth; i += 1) out.add(tree[i].id); return out; };

  const row = (id, name, count, depth = 0, suite = null) => (
    <li key={id || 'all'} className="group flex items-center gap-0.5 rounded-lg" style={{ paddingLeft: depth * 14, ...(value === id && { background: 'var(--nav-active-bg)' }) }}>
      {suite?.hasChildren
        ? <button className="btn-ghost !p-1" onClick={() => toggle(id)} aria-expanded={!closed.has(id)} aria-label={`${closed.has(id) ? 'Open' : 'Close'} ${name}`}><ChevronRight size={14} className={closed.has(id) ? '' : 'rotate-90'} /></button>
        : <span className="w-[22px] shrink-0" />}
      <button className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-sm" aria-current={value === id || undefined} onClick={() => onChange(id)}>
        <span className="truncate" style={value === id ? { fontWeight: 600 } : undefined}>{name}</span><span className="ml-auto text-xs text-2">{count}</span></button>
      {suite && !readOnly && <RowMenu label={`suite ${name}`} items={[
        { label: 'New suite inside', icon: FolderPlus, onClick: () => setEditing({ parentId: id }) },
        { label: 'Rename or move', icon: Pencil, onClick: () => setEditing(suite) },
        { label: 'Delete', icon: Trash2, danger: true, onClick: () => remove(suite) },
      ]} />}
    </li>
  );
  return (
    <section className="card h-fit !p-3 max-lg:hidden" aria-label="Suites">
      <div className="mb-1 flex items-center gap-2 px-1.5"><Folder size={16} className="text-brand" aria-hidden="true" /><h2 className="mr-auto text-sm font-semibold">Suites</h2>
        {!readOnly && <button className="btn-ghost btn-sm !px-1.5" onClick={() => setEditing({})} aria-label="New suite" title="New suite"><Plus size={16} /></button>}</div>
      <ul className="space-y-0.5">
        {row('', 'All test cases', total)}
        {visible.map((s) => row(s.id, s.name, s.total, s.depth, s))}
        {tree.length > 0 && row('none', 'Not in a suite', Math.max(0, total - inside))}
      </ul>
      {tree.length === 0 && !readOnly && <p className="px-1.5 pt-1 text-xs text-2">Suites are folders for test cases, for example Login or Checkout.</p>}
      {editing && (
        <Modal title={editing.id ? `Suite ${editing.name}` : 'New suite'} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="grid gap-3">
            <Field name="name" label="Name" required minLength={2} maxLength={80} defaultValue={editing.name} />
            <Field name="parentId" label="Inside" defaultValue={editing.parentId || ''} options={[{ value: '', label: 'Top level' }, ...suiteOptions(suites).filter((o) => !editing.id || !below(editing.id).has(o.value))]} />
            <div className="text-right"><button className="btn-primary">Save suite</button></div>
          </form>
        </Modal>
      )}
    </section>
  );
}
