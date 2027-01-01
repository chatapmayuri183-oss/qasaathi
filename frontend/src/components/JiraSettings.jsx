import { useState } from 'react';
import { api } from '../lib/api.js';
import { Field, formData, useLoad, useUi } from './ui.jsx';

/** Connects a project to Jira. The token is typed by the user, encrypted on the server and never shown again. */
export default function JiraSettings({ projectId }) {
  const path = `/projects/${projectId}/jira`;
  const state = useLoad(path);
  const { toast, confirm } = useUi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const c = state.data;
  if (!c) return null;
  const save = async (e) => {
    const body = formData(e);
    setBusy(true);
    try { await api(path, { method: 'PUT', body }); await state.reload(); setOpen(false); toast(`Connected to Jira project ${body.projectKey.toUpperCase()}`); }
    catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  };
  const disconnect = async () => {
    if (!(await confirm('Disconnect this project from Jira? Bugs keep their links.', 'Disconnect'))) return;
    try { await api(path, { method: 'DELETE' }); state.reload(); toast('Disconnected from Jira'); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <section className="space-y-3 text-sm" aria-label="Jira">
      <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-semibold">Jira</h3>
        {c.connected && !open && <><button className="btn btn-sm" onClick={() => setOpen(true)}>Change</button><button className="btn-danger btn-sm" onClick={disconnect}>Disconnect</button></>}
        {!c.connected && !open && <button className="btn btn-sm" onClick={() => setOpen(true)}>Connect to Jira</button>}</div>
      {c.connected ? <p className="text-2">Connected to project <b>{c.projectKey}</b> at {c.baseUrl}. New issues are created as {c.issueType}, by {c.email}.</p>
        : !open && <p className="text-2">Send bugs to Jira, or link them to issues that are already there. Works with the free Jira plan.</p>}
      {open && (
        <form onSubmit={save} className="tile grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field name="baseUrl" label="Jira address" required placeholder="https://your-team.atlassian.net" defaultValue={c.baseUrl} /></div>
          <Field name="projectKey" label="Jira project key" required placeholder="for example SHOP" defaultValue={c.projectKey} />
          <Field name="issueType" label="Issue type" required defaultValue={c.issueType || 'Bug'} />
          <Field name="email" type="email" label="Email of the Jira account" required defaultValue={c.email} autoComplete="off" />
          <Field name="token" type="password" label="API token" required={!c.connected} placeholder={c.connected ? 'saved' : ''} autoComplete="new-password" />
          <p className="text-xs text-2 sm:col-span-2">Create the token in your <a className="link" href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">Atlassian account</a> with “Create API token” (the one without scopes). It works for at most a year. We encrypt it and never show it again. Every issue is created in the name of this account.</p>
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Check and save'}</button></div>
        </form>
      )}
    </section>
  );
}
