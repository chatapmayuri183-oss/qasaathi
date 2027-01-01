import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FolderKanban } from 'lucide-react';
import { useApp } from '../App.jsx';
import { Async, Badge, CardTitle } from './ui.jsx';
import { RunProgress } from './RunProgress.jsx';

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One project with its results. Open goes to the page with everything that belongs to it. */
export function ProjectCard({ project: p, children }) {
  const { project } = useApp();
  const total = p._count.testCases;
  return (
    <article className="card card-hover flex flex-col gap-3 !p-5" aria-label={p.name}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="text-base font-semibold"><Link className="hover:underline" to={`/projects/${p.key}`}>{p.name}</Link></h2>
          <p className="text-xs text-2">{p.key} · {p.type} · {p.environment}{p.id === project?.id && <b style={{ color: 'var(--brand)' }}> · Current project</b>}</p></div>
        <Badge value={p.status} />
      </div>
      <p className="line-clamp-2 text-sm text-2">{p.description || 'No description'}</p>
      <dl className="flex flex-wrap justify-between gap-x-3 gap-y-2">
        {[['Requirements', p._count.requirements], ['Test cases', total], ['Open bugs', p.openBugs], ['Documents', p._count.documents]].map(([name, n]) => (
          <div key={name} className="flex flex-col-reverse"><dt className="text-xs text-2">{name}</dt><dd className="text-xl font-semibold tabular-nums text-[color:var(--heading)]">{n ?? 0}</dd></div>
        ))}
      </dl>
      {total > 0 ? <RunProgress counts={p.statuses || {}} compact /> : <p className="text-xs text-2">No test cases yet.</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <Link className="btn-primary" to={`/projects/${p.key}`} aria-label={`Open ${p.name}`}>Open<ArrowRight size={15} aria-hidden="true" /></Link>
        {children}
      </div>
    </article>
  );
}

/** Archived projects come last. */
export const inOrder = (list) => [...list].sort((a, b) => (a.status === 'ARCHIVED') - (b.status === 'ARCHIVED'));
const FIRST = 12;

/** Every project of this person, on the dashboard. */
export function ProjectGrid() {
  const { projects } = useApp();
  const [all, setAll] = useState(false);
  useEffect(() => { projects.reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- fresh numbers on every visit
  return (
    <section aria-label="Your projects">
      <CardTitle icon={FolderKanban} right={projects.data?.length > 0 && <span className="text-sm text-2">{plural(projects.data.length, 'project')}</span>}>Your projects</CardTitle>
      <Async state={projects} isEmpty={(d) => !d.length} empty="No projects yet. Create your first one.">{(list) => (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{inOrder(list).slice(0, all ? undefined : FIRST).map((p) => <ProjectCard key={p.id} project={p} />)}</div>
          {list.length > FIRST && !all && <div className="mt-4 text-center"><button className="btn" onClick={() => setAll(true)}>Show all {list.length} projects</button></div>}
        </>
      )}</Async>
    </section>
  );
}
