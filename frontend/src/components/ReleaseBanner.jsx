// The top of the dashboard answers the question of the product: is it safe to ship? Every word and mark here is a real result.
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Minus, Plus, X } from 'lucide-react';
import { useApp } from '../App.jsx';
import { dateOnly } from '../lib/api.js';
import { WaterlineBanner } from './WaterlineArt.jsx';
import { useLoad } from './ui.jsx';

const MARKS = {
  ok: { icon: Check, className: 'border-[#7BE8B5] bg-[#7BE8B5] text-[#14204A]', word: 'Done' },
  stop: { icon: X, className: 'border-[#FFB4BD] bg-[#1B1D4D] text-[#FFB4BD]', word: 'Keeps it back' },
  open: { icon: Minus, className: 'border-white/70 bg-[#1B1D4D] text-white', word: 'Still to do' },
};
/** Where each checkpoint is worked on. */
const linkOf = (key, release, project) => ({
  coverage: { to: '/requirements', state: { tab: 'rtm' } },
  tests: { to: release ? '/test-runs' : '/test-cases' },
  bugs: { to: '/bugs' },
  signoff: release ? { to: `/releases/${project.key}/${release.id}` } : { to: '/test-runs', state: { create: { releaseId: 'new' } } },
}[key]);

function answer(d) {
  if (!d.total) return ['Nothing to test yet', 'Add test cases, and the answer appears here.'];
  if (!d.started) return ['Testing has not started', 'Record the first result to see where you stand.'];
  if (d.decision === 'NO_GO') return ['Not safe to ship', 'The decision for this release is: do not ship.'];
  if (!d.ready) { const n = d.reasons?.length ?? d.missing; return ['Not safe to ship yet', `${n} ${n === 1 ? 'thing keeps' : 'things keep'} it back.`]; }
  if (!d.release) return ['Results look good', 'Test a release to make it official.'];
  if (d.risks.length && d.decision !== 'GO') return ['Safe to ship, with risks', `Everything is met. Know before you decide: ${d.risks.join(', ')}.`];
  return ['Safe to ship', d.decision === 'GO' ? 'Everything is met and the decision is made.' : 'Everything is met. The decision is still open.'];
}

function Answer({ project }) {
  const { readOnly } = useApp();
  const { data: d, error } = useLoad(`/dashboard/ship/${project.id}`);
  if (error) return <p role="alert" className="mt-4 text-sm text-white">{error}</p>;
  if (!d) return <p className="mt-4 min-h-[148px] text-sm text-white/85">Checking the results…</p>;
  const [title, reason] = answer(d);
  return (
    <div data-testid="ship-answer">
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-[28px] font-semibold leading-9 text-white">{title}</p>
          <p className="text-sm text-white/90">{reason} {d.release ? `For release ${d.release.name}${d.release.targetDate ? `, planned for ${dateOnly(d.release.targetDate)}` : ''}.` : d.total > 0 && 'From the latest result of every test case.'}</p>
        </div>
        {d.release
          ? <Link to={`/releases/${project.key}/${d.release.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-medium text-[#3B30B8] transition-colors hover:bg-[#ECE9FF]">See release {d.release.name}<ArrowRight size={16} aria-hidden="true" /></Link>
          : d.total > 0 && !readOnly && <Link to="/test-runs" state={{ create: { releaseId: 'new' } }} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-medium text-[#3B30B8] transition-colors hover:bg-[#ECE9FF]"><Plus size={16} aria-hidden="true" />Test a release</Link>}
      </div>
      {d.reasons?.length > 0 && d.started && !d.ready && <ul className="mt-4 space-y-1 text-sm text-white/90" aria-label="What keeps it back">
        {d.reasons.map((r) => <li key={r.key}><b className="font-semibold text-white">Needed:</b> {r.needed.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}. <b className="font-semibold text-white">Now:</b> {r.now}{r.detail && ` (${r.detail})`}.</li>)}
      </ul>}
      {/* The waterline: one mark for each checkpoint. */}
      <ol className="relative mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4" aria-label="Checkpoints">
        <li className="absolute left-3 right-1/4 top-[13px] hidden h-0.5 bg-white/30 lg:block" role="presentation" />
        {d.checkpoints.map((c) => {
          const mark = MARKS[c.state];
          return (
            <li key={c.key} className="relative">
              <Link {...linkOf(c.key, d.release, project)} className="group flex gap-3 rounded-lg text-white lg:flex-col lg:gap-2">
                <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 ${mark.className}`}><mark.icon size={16} strokeWidth={3} role="img" aria-label={mark.word} /></span>
                <span><span className="block text-sm font-semibold underline-offset-4 group-hover:underline">{c.label}</span><span className="block text-sm text-white/90">{c.text}</span></span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function ReleaseBanner() {
  const { user, canCreate, projects, project, selectProject } = useApp();
  const list = projects.data || [];
  return (
    <section className="hero rounded-2xl px-5 py-6 shadow-[var(--shadow-md)] sm:px-8 sm:py-7" aria-label="Is it safe to ship?">
      <WaterlineBanner className="absolute inset-0 h-full w-full" />
      <div className="relative">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div>
            <h1 className="page-title !text-[28px] !leading-9 !text-white">Dashboard</h1>
            <p className="mt-1 text-base text-white/90">Welcome back, {user.name.split(' ')[0]}!</p>
          </div>
          {canCreate && <Link to="/projects" state={{ create: true }} className="inline-flex items-center gap-1.5 rounded-lg border border-white/50 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"><Plus size={16} aria-hidden="true" />New project</Link>}
        </div>
        {project && (
          <div className="mt-5 rounded-2xl border border-white/20 bg-[#1B1D4D]/85 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-base font-medium text-white">
              <label htmlFor="ship-project">Is it safe to ship?</label>
              <select id="ship-project" className="max-w-full rounded-lg border border-white/40 bg-[#1B1D4D] px-3 py-1.5 text-sm text-white" value={project.id} onChange={(e) => selectProject(e.target.value)}>
                {list.map((p) => <option key={p.id} value={p.id}>{p.key} — {p.name}</option>)}
              </select>
            </div>
            <Answer key={project.id} project={project} />
          </div>
        )}
        {projects.data && !project && <p className="mt-5 text-base text-white">Create a project, and this page tells you if it is safe to ship.</p>}
      </div>
    </section>
  );
}
