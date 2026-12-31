import { useState } from 'react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import CopyLink from './CopyLink.jsx';
import { Field, formData, useUi } from './ui.jsx';

export const ROLES = [
  { value: 'LEAD', label: 'Lead' }, { value: 'TESTER', label: 'Tester' }, { value: 'DEVELOPER', label: 'Developer' }, { value: 'VIEWER', label: 'Viewer' },
];
export const roleName = (r) => ROLES.find((x) => x.value === r)?.label || r;
const MEANING = 'A lead does everything, also the team and settings. A tester does all testing work. A developer reads everything and works on bugs. A viewer only reads.';

/** Who works on a project, what each person may do, and who is invited. */
export default function Team({ project: p, act }) {
  const { user } = useApp();
  const { toast, confirm } = useUi();
  const [made, setMade] = useState(null); // the invitation just created, with its link
  const lead = p.myRole === 'LEAD';
  const url = `/projects/${p.id}`;
  const add = async (e) => {
    const body = formData(e); const form = e.currentTarget;
    try {
      const done = await api(`${url}/members`, { method: 'POST', body });
      setMade(done ? { ...done, email: body.email } : null);
      await act(null, null, done ? (done.emailed ? `Invitation sent to ${body.email}` : 'Invitation created') : 'Member added');
      form.reset();
    } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <section className="space-y-3" aria-label="Members">
      <h3 className="font-semibold">Members</h3>
      <p className="text-xs text-2">{MEANING}</p>
      {p.members.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto min-w-0 break-words">{m.name}{m.id === user.id && ' (you)'}<span className="block text-xs text-2">{m.email}</span></span>
          {lead && m.id !== p.createdById ? <>
            <select className="input !w-auto" aria-label={`Role of ${m.name}`} value={m.projectRole} onChange={(e) => act(`${url}/members/${m.id}`, { method: 'PATCH', body: { role: e.target.value } }, `${m.name} is now a ${roleName(e.target.value).toLowerCase()}`)}>{ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select>
            <button className="btn-danger btn-sm" aria-label={`Remove ${m.name}`} onClick={async () => (await confirm(`Remove ${m.name} from this project? Their work stays.`, 'Remove')) && act(`${url}/members/${m.id}`, { method: 'DELETE' }, 'Member removed')}>Remove</button>
          </> : <span className="tag tone-neutral">{roleName(m.projectRole)}</span>}</div>
      ))}
      {p.invites.map((i) => (
        <div key={i.id} className="flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto min-w-0 break-words">{i.email}<span className="block text-xs text-2">Invited as a {roleName(i.role).toLowerCase()}. {new Date(i.expiresAt) < new Date() ? 'The invitation has expired.' : `Valid until ${new Date(i.expiresAt).toLocaleDateString()}.`}</span></span>
          <button className="btn btn-sm" onClick={async () => { try { setMade({ ...(await api(`${url}/members`, { method: 'POST', body: { email: i.email, role: i.role } })), email: i.email }); await act(null, null, 'New link created. The old one no longer works'); } catch (err) { toast(err.message, 'error'); } }}>New link</button>
          <button className="btn-danger btn-sm" onClick={() => act(`${url}/invites/${i.id}`, { method: 'DELETE' }, 'Invitation taken back')}>Take back</button></div>
      ))}
      {made && (
        <div className="callout space-y-2 text-sm" role="status">
          <p>{made.emailed ? `We sent the invitation to ${made.email}. You can also send this link yourself:` : `Email is not set up on this server, so send this link to ${made.email} yourself:`}</p>
          <div className="flex gap-2"><input className="input font-mono !text-xs" readOnly aria-label="Invitation link" value={made.link} onFocus={(e) => e.target.select()} /><CopyLink path={new URL(made.link).pathname} /></div>
        </div>
      )}
      {lead && (
        <form onSubmit={add} className="grid items-end gap-2 sm:grid-cols-[1fr_9rem_auto]">
          <Field name="email" type="email" label="Email" required maxLength={200} />
          <Field name="role" label="Role" options={ROLES} defaultValue="TESTER" />
          <button className="btn">Add or invite</button>
        </form>
      )}
    </section>
  );
}
