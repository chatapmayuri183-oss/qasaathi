import { label } from '../lib/api.js';

const STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN'];
const FILL = { PASSED: 'var(--st-passed-fill)', FAILED: 'var(--st-failed-fill)', BLOCKED: 'var(--st-blocked-fill)', SKIPPED: 'var(--st-skipped-fill)' };
const sum = (counts) => STATUSES.reduce((n, s) => n + (counts[s] || 0), 0);

/** One bar split by result, with the numbers written out below it. */
export function RunProgress({ counts, compact = false }) {
  const total = sum(counts) || 1;
  const done = total - (counts.NOT_RUN || 0);
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full" style={{ background: 'var(--surface-2)' }} role="img" aria-label={`${done} of ${total} tests done: ${STATUSES.filter((s) => counts[s]).map((s) => `${counts[s]} ${label(s).toLowerCase()}`).join(', ')}`}>
        {STATUSES.filter((s) => s !== 'NOT_RUN' && counts[s]).map((s) => <span key={s} style={{ width: `${(counts[s] / total) * 100}%`, background: FILL[s], borderRight: '2px solid var(--card)' }} />)}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-2">
        <b style={{ color: 'var(--text)' }}>{Math.round((done / total) * 100)}% done</b>
        {STATUSES.filter((s) => counts[s] || (!compact && s !== 'SKIPPED')).map((s) => <span key={s}>{counts[s] || 0} {label(s).toLowerCase()}</span>)}
      </p>
    </div>
  );
}
