import { useState } from 'react';
import { Link } from 'react-router-dom';
import CustomFields from '../components/CustomFields.jsx';
import JiraSettings from '../components/JiraSettings.jsx';
import Team from '../components/Team.jsx';
import { useOpenOnArrival } from '../lib/arrival.js';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, Badge, Field, Modal, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

export default function Projects() {
  const { projects, selectProject, canCreate, project } = useApp();
  const canEdit = (p) => p.myRole === 'LEAD'; // others see who is in the project, but cannot change its details
  const { toast } = useUi();
  const [editing, setEditing] = useState(null);
  useOpenOnArrival('create', () => { if (canCreate) setEditing({}); }); // "New project" on the dashboard

  const [adding, setAdding] = useState(false);
  const sample = async () => {
    setAdding(true);
    try { const p = await api('/projects/sample', { method: 'POST', body: {} }); await projects.reload(); selectProject(p.id); toast(`Sample project ${p.key} created`); } catch (err) { toast(err.message, 'error'); }
    setAdding(false);
  };

  const save = async (e) => {
    const body = formData(e);
    try {
      const saved = await api(editing.id ? `/projects/${editing.id}` : '/projects', { method: editing.id ? 'PATCH' : 'POST', body });
      await projects.reload(); selectProject(saved.id); setEditing(null); toast('Project saved');
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Projects</ModuleTitle>
        {canCreate && <button className="btn" disabled={adding} onClick={sample}>{adding ? 'Creating…' : 'Add sample project'}</button>}
        {canCreate && <button className="btn-primary" onClick={() => setEditing({})}>New project</button>}
      </div>
      <Async state={projects} isEmpty={(d) => !d.length} empty="No projects yet. Create your first one.">{(list) => (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <article key={p.id} className={`card space-y-2 ${p.id === project?.id ? 'ring-2 ring-[var(--brand)]' : ''}`}>
              <div className="flex items-start justify-between gap-2"><h2 className="font-semibold">{p.key} — {p.name}</h2><Badge value={p.status} /></div>
              <p className="text-sm text-2">{p.description || 'No description'}</p>
              <p className="text-xs text-2">{p.type} · {p.environment} · {p._count.testCases} test cases · {p._count.bugs} bugs · {p._count.members} members</p>
              <div className="flex gap-2">
                <button className="btn" onClick={() => selectProject(p.id)}>Open</button>
                {canCreate && <button className="btn" onClick={() => setEditing(p)}>{canEdit(p) ? 'Manage' : 'Members and suites'}</button>}
              </div>
            </article>
          ))}
        </div>
      )}</Async>
      {editing && (
        <Modal title={editing.id ? `${canEdit(editing) ? 'Manage' : 'Members and suites of'} ${editing.key}` : 'New project'} draft={`project-${editing.id || 'new'}`} onClose={() => setEditing(null)}>
          {(!editing.id || canEdit(editing)) && <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            {!editing.id && <Field name="key" label="Key (for example SHOP)" required maxLength={8} />}
            <Field name="name" label="Name" required defaultValue={editing.name} />
            <Field name="type" label="Project type" options={['Web', 'API', 'Mobile', 'Desktop']} defaultValue={editing.type || 'Web'} />
            <Field name="environment" label="Environment" options={['Dev', 'QA', 'Staging', 'Production']} defaultValue={editing.environment || 'QA'} />
            <Field name="startDate" label="Start date" type="date" defaultValue={editing.startDate?.slice(0, 10)} />
            <Field name="endDate" label="End date" type="date" defaultValue={editing.endDate?.slice(0, 10)} />
            {editing.id && <Field name="status" label="Status" options={['ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']} defaultValue={editing.status} />}
            {editing.id && <Field name="reviewCases" label="Review of test cases" options={[{ value: 'false', label: 'Off' }, { value: 'true', label: 'On: a second person approves them' }]} defaultValue={String(!!editing.reviewCases)} />}
            <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" defaultValue={editing.description} /></div>
            <div className="sm:col-span-2 text-right"><button className="btn-primary">Save project</button></div>
          </form>}
          {editing.id && <Manage id={editing.id} onDeleted={async () => { await projects.reload(); setEditing(null); }} />}
        </Modal>
      )}
    </>
  );
}

function Manage({ id, onDeleted }) {
  const state = useLoad(`/projects/${id}`);
  const { user, selectProject } = useApp();
  const { toast, confirm } = useUi();
  const act = async (path, options, message) => {
    try { if (path) await api(path, options); await state.reload(); toast(message); return true; }
    catch (err) { toast(err.message, 'error'); return false; }
  };
  const add = (path, message) => async (e) => {
    const body = formData(e); const form = e.currentTarget;
    if (await act(`/projects/${id}/${path}`, { method: 'POST', body }, message)) form.reset();
  };
  const remove = async () => {
    if (!(await confirm('Delete this project with all its test cases and bugs? This cannot be undone.'))) return;
    try { await api(`/projects/${id}`, { method: 'DELETE' }); toast('Project deleted'); onDeleted(); }
    catch (err) { toast(err.message, 'error'); }
  };

  return (
    <Async state={state}>{(p) => {
      const creator = user.role === 'ADMIN' || p.createdById === user.id;
      const canWork = ['LEAD', 'TESTER'].includes(p.myRole);
      return (
        <div className="mt-4 space-y-3 border-t border-theme pt-4">
          <Team project={p} act={act} />
          {p.myRole === 'LEAD' && <CustomFields projectId={id} />}
          {p.myRole === 'LEAD' && <JiraSettings projectId={id} />}
          <h3 className="font-semibold">Test suites</h3>
          {p.suites.length === 0 && <p className="text-sm text-2">No suites yet.</p>}
          {p.suites.map((s) => (
            <div key={s.id} className="flex justify-between text-sm"><span>{s.name} ({s._count.testCases} cases)</span>
              {canWork && <button className="btn-danger" onClick={async () => (await confirm(`Delete suite "${s.name}"? Its test cases are kept.`)) && act(`/projects/${id}/suites/${s.id}`, { method: 'DELETE' }, 'Suite deleted')}>Delete</button>}</div>
          ))}
          {canWork && <form onSubmit={add('suites', 'Suite created')} className="flex gap-2"><input className="input" name="name" placeholder="New suite name *" aria-label="Suite name" required minLength={2} /><button className="btn whitespace-nowrap">Add suite</button></form>}
          {p.myRole === 'LEAD' && <div className="flex flex-wrap items-center gap-2 text-sm"><h3 className="font-semibold">Activity log</h3><span className="mr-auto text-2">Who did what in this project, and when.</span><Link className="btn btn-sm" to="/activity" onClick={() => selectProject(id)}>Open activity log</Link></div>}
          {creator && <button className="btn-danger" onClick={remove}>Delete project</button>}
        </div>
      );
    }}</Async>
  );
}
