import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useApp } from '../App.jsx';
import { formData, useLoad } from './ui.jsx';
import { dateTime } from '../lib/api.js';

/** The same bug in Jira: create it there, link an issue, or see its status. Shown only when the project uses Jira. */
export default function JiraLink({ path, bug: b, readOnly, act }) {
  const { project } = useApp();
  const { data: c } = useLoad(`/projects/${project.id}/jira`);
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!b.jiraKey && (!c?.connected || readOnly || b.archivedAt)) return null;
  const run = async (url, options, message) => { setBusy(true); const done = await act(url, options, message); setBusy(false); return done; };
  return (
    <section className="tile flex flex-wrap items-center gap-2 text-sm" aria-label="Jira"><b className="mr-1">Jira</b>
      {b.jiraKey ? <>
        <a className="link inline-flex items-center gap-1" href={b.jiraUrl} target="_blank" rel="noreferrer">{b.jiraKey}<ExternalLink size={13} aria-hidden="true" /></a>
        {b.jiraStatus && <span className="tag tone-neutral">{b.jiraStatus}</span>}
        <span className="mr-auto text-xs text-2">checked {dateTime(b.jiraCheckedAt)}</span>
        {!readOnly && c?.connected && <button className="btn btn-sm" disabled={busy} onClick={() => run(`${path}/jira/refresh`, { method: 'POST' }, 'Jira status updated')}>Check status</button>}
        {!readOnly && <button className="btn-ghost btn-sm" disabled={busy} onClick={() => run(`${path}/jira`, { method: 'DELETE' }, 'Link removed. The issue stays in Jira')}>Unlink</button>}
      </> : linking ? (
        <form className="flex flex-1 flex-wrap gap-2" onSubmit={async (e) => { const body = formData(e); if (await run(`${path}/jira`, { method: 'POST', body }, 'Linked to Jira')) setLinking(false); }}>
          <input className="input !w-auto min-w-0 flex-1" name="issue" aria-label="Jira issue" placeholder={`${c.projectKey}-12 or its address *`} required autoFocus /><button className="btn" disabled={busy}>Link</button><button type="button" className="btn-ghost" onClick={() => setLinking(false)}>Cancel</button></form>
      ) : <>
        <button className="btn btn-sm" disabled={busy} onClick={() => run(`${path}/jira`, { method: 'POST', body: {} }, 'Issue created in Jira')}>{busy ? 'Creating…' : 'Create issue in Jira'}</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => setLinking(true)}>Link an issue</button>
      </>}
    </section>
  );
}
