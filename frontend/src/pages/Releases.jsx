import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { plural } from '../components/ProjectCard.jsx';
import { Async, Badge, Field, Modal, ModuleTitle, RowMenu, formData, useLoad, useUi } from '../components/ui.jsx';
import { api, dateOnly, label } from '../lib/api.js';
import { useOpenOnArrival } from '../lib/arrival.js';

const STATUSES = ['PLANNED', 'TESTING', 'RELEASED', 'CANCELLED'];

/** The versions of the project. Each one has its own page that shows if it is safe to ship. */
export default function Releases() {
  const { project, owner, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}/releases`;
  const state = useLoad(base);
  const [adding, setAdding] = useState(false);
  useOpenOnArrival('create', () => { if (!readOnly) setAdding(true); });
  const act = async (path, options, message) => {
    try { await api(`${base}${path}`, options); await state.reload(); toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const add = async (e) => { if (await act('', { method: 'POST', body: formData(e) }, 'Release added')) setAdding(false); };
  const remove = async (r) => (await confirm(`Delete release ${r.name}? Its test runs are kept.`, 'Delete')) && act(`/${r.id}`, { method: 'DELETE' }, 'Release deleted');
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Releases</ModuleTitle>
        {!readOnly && <button className="btn-primary" onClick={() => setAdding(true)}>Add release</button>}
      </div>
      <p className="max-w-3xl text-sm text-2">A release groups the test runs of one version. Open it to see if it is safe to ship, note the decision, and share a read-only page.</p>
      <Async state={state} isEmpty={(d) => !d.length} empty="No releases yet. Add the version you are testing, for example 2.4, and choose it when you start a test run.">{(list) => (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map((r) => (
          <article key={r.id} className="card space-y-3 !p-5 text-sm">
            <div className="flex items-start justify-between gap-2"><h2 className="min-w-0 break-words text-base font-semibold"><Link className="link" to={`/releases/${project.key}/${r.id}`}>Release {r.name}</Link></h2>
              {owner && !readOnly ? <RowMenu label={`release ${r.name}`} items={[{ label: 'Delete', icon: Trash2, danger: true, onClick: () => remove(r) }]} /> : null}</div>
            <p className="text-2">{plural(r._count.runs, 'test run')}{r.targetDate && ` · planned for ${dateOnly(r.targetDate)}`}</p>
            <div className="flex flex-wrap items-center gap-2">
              {readOnly ? <Badge value={r.status} /> : <select className="input !w-auto" aria-label={`Status of release ${r.name}`} value={r.status} onChange={(e) => act(`/${r.id}`, { method: 'PATCH', body: { status: e.target.value } }, 'Release saved')}>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>}
              <Link className="btn-soft" to={`/releases/${project.key}/${r.id}`}>Is it safe to ship?</Link>
            </div>
          </article>
        ))}</div>
      )}</Async>
      {adding && (
        <Modal title="New release" onClose={() => setAdding(false)}>
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
            <Field name="name" label="Name" required maxLength={60} placeholder="for example 2.4" /><Field name="targetDate" label="Planned date" type="date" />
            <div className="text-right sm:col-span-2"><button className="btn-primary">Add release</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
