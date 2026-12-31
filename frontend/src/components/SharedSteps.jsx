import { useState } from 'react';
import StepsEditor, { readSteps } from './StepsEditor.jsx';
import { api } from '../lib/api.js';
import { Async, Field, Modal, formData, useLoad, useUi } from './ui.jsx';

/** Steps that many test cases use, such as logging in. Written once, changed everywhere. */
export default function SharedSteps({ base, readOnly, onClose }) {
  const path = `${base}/shared-steps`;
  const state = useLoad(path);
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState(null);
  const save = async (e) => {
    const body = formData(e);
    const data = { name: body.name, ...readSteps(body.steps) };
    if (!data.steps.length) { toast('Write at least one step', 'error'); return; }
    if (editing.used && !(await confirm(`${editing.used} test case${editing.used === 1 ? ' uses' : 's use'} these steps and will change too. Save?`, 'Save'))) return;
    try {
      const { changedCases } = await api(editing.id ? `${path}/${editing.id}` : path, { method: editing.id ? 'PUT' : 'POST', body: data });
      toast(changedCases ? `Saved. ${changedCases} test case${changedCases === 1 ? '' : 's'} changed too` : 'Shared steps saved');
      setEditing(null); state.reload();
    } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async (s) => {
    if (!(await confirm(`Delete “${s.name}”?${s.used ? ` The ${s.used} test case${s.used === 1 ? '' : 's'} using it will get their own copy of the steps.` : ''}`, 'Delete'))) return;
    try { await api(`${path}/${s.id}`, { method: 'DELETE' }); toast('Shared steps deleted'); state.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  if (editing) return (
    <Modal key="edit" title={editing.id ? `Change “${editing.name}”` : 'New shared steps'} draft={`shared-${editing.id || base}`} onClose={() => setEditing(null)}>
      <form onSubmit={save} className="grid gap-3">
        <Field name="name" label="Name" required minLength={2} maxLength={100} placeholder="for example Log in as a customer" defaultValue={editing.name} />
        <StepsEditor steps={editing.steps} expected={editing.stepExpected} />
        <div className="text-right"><button className="btn-primary">Save shared steps</button></div>
      </form>
    </Modal>
  );
  return (
    <Modal key="list" title="Shared steps" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><p className="mr-auto max-w-md text-2">Write steps that many test cases need once, such as logging in. When they change here, every test case that uses them changes too.</p>
          {!readOnly && <button className="btn-primary" onClick={() => setEditing({})}>New shared steps</button>}</div>
        <Async state={state} isEmpty={(d) => !d.length} empty="No shared steps yet.">{(list) => list.map((s) => (
          <details key={s.id} className="tile"><summary className="cursor-pointer"><b>{s.name}</b> <span className="text-2">· {s.steps.length} step{s.steps.length === 1 ? '' : 's'} · used by {s.used} test case{s.used === 1 ? '' : 's'}</span></summary>
            <ol className="my-2 list-decimal space-y-1 pl-6">{s.steps.map((t, i) => <li key={i}>{t}{s.stepExpected[i] && <span className="block text-2">Expected: {s.stepExpected[i]}</span>}</li>)}</ol>
            {!readOnly && <div className="flex gap-2"><button className="btn btn-sm" onClick={() => setEditing(s)}>Change</button><button className="btn-danger btn-sm" onClick={() => remove(s)}>Delete</button></div>}
          </details>
        ))}</Async>
      </div>
    </Modal>
  );
}
