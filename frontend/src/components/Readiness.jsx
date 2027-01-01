// Is this release safe to ship? Used inside the app and on the read-only page that managers open without an account.
import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react';
import { label } from '../lib/api.js';
import { LogoMark } from './Logo.jsx';
import { Badge } from './ui.jsx';
import { RunProgress } from './RunProgress.jsx';

export const verdictOf = (r) => (r.ready ? (r.risks?.length ? 'Safe to ship, with risks' : 'Safe to ship') : r.started ? 'Not safe to ship yet' : 'Testing has not started');
const day = (v) => new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export default function Readiness({ data: r, linkTo = (type, code) => code }) {
  const missing = r.checks.filter((c) => !c.ok);
  return (
    <div className="space-y-5">
      <section className={`card flex flex-wrap items-center gap-4 !p-5 ${r.ready ? 'tone-pass' : r.started ? 'tone-warn' : 'tone-neutral'}`} style={{ borderColor: 'var(--tone-fill)', borderLeftWidth: 6 }} data-testid="verdict">
        {/* The tick of the logo appears only when the release really is ready. */}
        {r.ready ? <LogoMark size={56} /> : r.started ? <CircleAlert size={44} style={{ color: 'var(--tone)' }} aria-hidden="true" /> : <CircleDashed size={44} style={{ color: 'var(--tone)' }} aria-hidden="true" />}
        <div className="min-w-0 flex-1"><p className="text-2xl font-semibold text-[color:var(--heading)]">{verdictOf(r)}</p>
          <p className="text-sm text-2">{r.ready ? `Everything this release needs is met.${r.risks?.length ? ` Know before you decide: ${r.risks.join(', ')}.` : ''}` : missing.length ? `${missing.length} of ${r.checks.length} checks ${missing.length === 1 ? 'is' : 'are'} not met.` : 'Start a test run for this release to see the result.'}</p></div>
        {r.decision && <div className="tile text-sm"><p><b>{r.decision === 'GO' ? 'Decision: ship it' : 'Decision: do not ship'}</b></p>
          <p className="text-2">{r.decidedBy ? `${r.decidedBy}, ` : ''}{day(r.decidedAt)}</p>{r.decisionNote && <p className="max-w-sm whitespace-pre-wrap break-words">{r.decisionNote}</p>}</div>}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card !p-5"><h2 className="mb-3 text-base font-semibold">What this release needs</h2>
          {r.checks.length === 0 ? <p className="text-sm text-2">No rules are set.</p> : <ul className="space-y-3 text-sm">{r.checks.map((c) => (
            <li key={c.key} className="flex items-start gap-2.5">{c.ok ? <CircleCheck size={18} className="mt-0.5 shrink-0 text-pass" aria-label="Met" /> : <CircleAlert size={18} className="mt-0.5 shrink-0 text-fail" aria-label="Not met" />}
              <span className="flex-1">{c.label}{c.detail && <span className="block text-xs text-2">{c.detail}</span>}</span><b className="tabular-nums">{c.actual}</b></li>
          ))}</ul>}
        </section>
        <section className="card !p-5"><h2 className="mb-3 text-base font-semibold">Test results</h2>
          {r.total === 0 ? <p className="text-sm text-2">No tests yet.</p> : <><RunProgress counts={r.counts} />
            <p className="mt-3 text-sm text-2">{r.total} tests, each counted once with its newest result.</p></>}
          {r.runs.length > 0 && <ul className="mt-4 space-y-3 border-t border-theme pt-4">{r.runs.map((run) => (
            <li key={run.code} className="text-sm"><p className="mb-1 flex flex-wrap items-center gap-x-2"><b>{run.name}</b><span className="text-xs text-2">{[run.code, run.build && `build ${run.build}`, run.environment, label(run.state)].filter(Boolean).join(' · ')}</span></p><RunProgress counts={run.counts} compact /></li>
          ))}</ul>}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card !p-5"><h2 className="mb-3 text-base font-semibold">Failed and blocked tests ({r.problems.length})</h2>
          {r.problems.length === 0 ? <p className="text-sm text-2">None.</p> : <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">{r.problems.map((t) => (
            <li key={t.code} className="flex flex-wrap items-center gap-2"><Badge value={t.status} /><span className="font-mono text-xs">{linkTo('test-cases', t.code)}</span><span className="mr-auto">{t.title}</span>{t.priority && <Badge value={t.priority} />}</li>
          ))}</ul>}
        </section>
        <section className="card !p-5"><h2 className="mb-1 text-base font-semibold">Open bugs in the project ({r.openBugs})</h2>
          <p className="mb-3 text-sm text-2">{['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => `${r.severities[s]} ${label(s).toLowerCase()}`).join(', ')}</p>
          <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">{r.bugs.map((b) => (
            <li key={b.code} className="flex flex-wrap items-center gap-2"><Badge value={b.severity} /><span className="font-mono text-xs">{linkTo('bugs', b.code)}</span><span className="mr-auto">{b.title}</span><span className="text-xs text-2">{label(b.status)}</span></li>
          ))}</ul>
          {r.openBugs > r.bugs.length && <p className="mt-2 text-xs text-2">and {r.openBugs - r.bugs.length} more</p>}
        </section>
      </div>
      {(r.untestedTotal > 0 || r.uncovered?.length > 0) && (
        <section className="card !p-5" aria-label="Not tested"><h2 className="mb-1 text-base font-semibold">What was not tested</h2>
          <p className="mb-3 text-sm text-2">Nobody knows if these parts work.</p>
          <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">
            {(r.uncovered || []).map((q) => <li key={q.code} className="flex flex-wrap items-center gap-2"><span className="tag tone-warn">No test</span><span className="font-mono text-xs">{linkTo('requirements', q.code)}</span><span className="mr-auto">{q.title}</span><Badge value={q.priority} /></li>)}
            {(r.untested || []).map((t) => <li key={t.code} className="flex flex-wrap items-center gap-2"><Badge value={t.status} /><span className="font-mono text-xs">{linkTo('test-cases', t.code)}</span><span className="mr-auto">{t.title}</span>{t.priority && <Badge value={t.priority} />}</li>)}
          </ul>
          {r.untestedTotal > (r.untested?.length || 0) && <p className="mt-2 text-xs text-2">and {r.untestedTotal - r.untested.length} more</p>}
        </section>
      )}
      {r.coverage.total > 0 && <p className="text-sm text-2">{r.coverage.covered} of {r.coverage.total} requirements have test cases ({r.coverage.coveragePercent}%).</p>}
    </div>
  );
}
