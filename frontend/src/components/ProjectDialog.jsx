import { Link } from 'react-router-dom';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import CustomFields from './CustomFields.jsx';
import JiraSettings from './JiraSettings.jsx';
import Team from './Team.jsx';
import { Async, Field, Modal, formData, useLoad, useUi } from './ui.jsx';

const ENVIRONMENTS = ['Dev', 'QA', 'Staging', 'Production'];

/** Creates a project, or changes one: its details, members, own fields, Jira and suites. */
export default function ProjectDialog({ project: p, onClose, onSaved, onDeleted }) {
  const { toast } = useUi();
  const lead = p.myRole === 'LEAD'; // others see who is in the project, but cannot change its details
  const save = async (e) => {
    const body = formData(e);
    try {
      const saved = await api(p.id ? `/projects/${p.id}` : '/projects', { method: p.id ? 'PATCH' : 'POST', body });
      toast('Project saved'); await onSaved(saved, !p.id);
    } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <Modal title={p.id ? `${lead ? 'Manage' : 'Members and suites of'} ${p.key}` : 'New project'} draft={`project-${p.id || 'new'}`} onClose={onClose}>
      {(!p.id || lead) && <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        {!p.id && <Field name="key" label="Key (for example SHOP)" required maxLength={8} />}
        <Field name="name" label="Name" required defaultValue={p.name} />
        <Field name="type" label="Project type" options={['Web', 'API', 'Mobile', 'Desktop']} defaultValue={p.type || 'Web'} />
        <Field name="environment" label="Main environment" required maxLength={40} defaultValue={p.environment || 'QA'} />
        <div className="sm:col-span-2"><Field name="environments" label="Environments where you test (separate them with commas)" maxLength={800} placeholder="Dev, QA, Staging, Production" defaultValue={(p.environments || ENVIRONMENTS).join(', ')} />
          <p className="mt-1 text-xs text-2">Test runs, results and bugs offer these names, and Reports compares them.</p></div>
        <Field name="startDate" label="Start date" type="date" defaultValue={p.startDate?.slice(0, 10)} />
        <Field name="endDate" label="End date" type="date" defaultValue={p.endDate?.slice(0, 10)} />
        {p.id && <Field name="status" label="Status" options={['ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']} defaultValue={p.status} />}
        {p.id && <Field name="reviewCases" label="Review of test cases" options={[{ value: 'false', label: 'Off' }, { value: 'true', label: 'On: a second person approves them' }]} defaultValue={String(!!p.reviewCases)} />}
        <div className="sm:col-span-2"><Field name="description" label="Description" as="textarea" defaultValue={p.description} /></div>
        <div className="sm:col-span-2 text-right"><button className="btn-primary">Save project</button></div>
      </form>}
      {p.id && <Manage id={p.id} onDeleted={onDeleted} />}
    </Modal>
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
