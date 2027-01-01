import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProjectCard, inOrder } from '../components/ProjectCard.jsx';
import ProjectDialog from '../components/ProjectDialog.jsx';
import { useOpenOnArrival } from '../lib/arrival.js';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, useUi, ModuleTitle } from '../components/ui.jsx';

export default function Projects() {
  const { projects, selectProject, canCreate } = useApp();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  useOpenOnArrival('create', () => { if (canCreate) setEditing({}); }); // "New project" on the dashboard
  useEffect(() => { projects.reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- fresh numbers on every visit

  const sample = async () => {
    setAdding(true);
    try { const p = await api('/projects/sample', { method: 'POST', body: {} }); await projects.reload(); toast(`Sample project ${p.key} created`); navigate(`/projects/${p.key}`); } catch (err) { toast(err.message, 'error'); setAdding(false); }
  };
  const saved = async (p, isNew) => { await projects.reload(); selectProject(p.id); setEditing(null); if (isNew) navigate(`/projects/${p.key}`); };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ModuleTitle className="mr-auto">Projects</ModuleTitle>
        {canCreate && <button className="btn" disabled={adding} onClick={sample}>{adding ? 'Creating…' : 'Add sample project'}</button>}
        {canCreate && <button className="btn-primary" onClick={() => setEditing({})}>New project</button>}
      </div>
      <p className="max-w-3xl text-sm text-2">Open a project to see everything in it: requirements, test cases, runs, bugs, documents, AI conversations and more.</p>
      <Async state={projects} isEmpty={(d) => !d.length} empty="No projects yet. Create your first one.">{(list) => (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{inOrder(list).map((p) => (
          <ProjectCard key={p.id} project={p}>{canCreate && <button className="btn" onClick={() => setEditing(p)}>{p.myRole === 'LEAD' ? 'Manage' : 'Members and suites'}</button>}</ProjectCard>
        ))}</div>
      )}</Async>
      {editing && <ProjectDialog project={editing} onClose={() => setEditing(null)} onSaved={saved} onDeleted={async () => { await projects.reload(); setEditing(null); }} />}
    </>
  );
}
