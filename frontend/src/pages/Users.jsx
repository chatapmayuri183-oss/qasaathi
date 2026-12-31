import { useState } from 'react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, Pager, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const EVENTS = {
  LOGIN: 'Logged in', LOGIN_FAILED: 'Login failed', REGISTERED: 'Created an account', PASSWORD_CHANGED: 'Changed the password', PASSWORD_RESET: 'Set a new password with a reset link',
  RESET_LINK: 'A reset link was made', ROLE_CHANGED: 'Role changed', TWO_STEP_ON: 'Two-step login switched on', TWO_STEP_OFF: 'Two-step login switched off',
  SIGN_IN_ADDED: 'Connected a company account', SIGN_IN_REMOVED: 'Removed a company account', PROJECT_DELETED: 'Deleted a project',
};

/** What happened to accounts, for admins only. */
function Events() {
  const [query, setQuery] = useState({ type: '', page: 1 });
  const state = useLoad(`/auth/events?page=${query.page}${query.type && `&type=${query.type}`}`);
  return (
    <>
      <select className="input sm:!w-72" aria-label="Filter by event" value={query.type} onChange={(e) => setQuery({ type: e.target.value, page: 1 })}><option value="">All events</option>{Object.entries(EVENTS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <Async state={state} isEmpty={(d) => !d.total} empty="Nothing recorded yet. Logins and account changes appear here from now on.">{(d) => (
        <>
          <div className="card overflow-x-auto !p-0"><table className="stack w-full">
            <thead><tr>{['When', 'Account', 'What happened', 'Details'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{d.items.map((e) => (
              <tr key={e.id}><td className="td whitespace-nowrap">{new Date(e.createdAt).toLocaleString()}</td>
                <td className="td main">{e.user ? <>{e.user.name}<span className="block text-xs text-2">{e.user.email}</span></> : 'Deleted account'}</td>
                <td className="td">{EVENTS[e.type] || e.type}</td><td className="td">{[e.detail, e.byName && `by ${e.byName}`].filter(Boolean).join(', ')}</td></tr>
            ))}</tbody></table></div>
          <Pager data={d} onPage={(page) => setQuery({ ...query, page })} />
        </>
      )}</Async>
    </>
  );
}

export default function Users() {
  const [tab, setTab] = useState('users');
  const state = useLoad('/auth/users');
  const { user } = useApp();
  const { toast, confirm } = useUi();
  const stopCodes = async (u) => {
    if (!(await confirm(`Switch off two-step login for ${u.name}? Do this only when you are sure who is asking, for example after a call. This also logs them out everywhere.`, 'Switch off'))) return;
    try { await api(`/auth/users/${u.id}/two-factor/off`, { method: 'POST' }); toast(`Two-step login is off for ${u.name}`); state.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const resetLink = async (u) => {
    try {
      const { link } = await api(`/auth/users/${u.id}/reset-link`, { method: 'POST' });
      await navigator.clipboard.writeText(link).catch(() => {});
      window.prompt(`One-time reset link for ${u.name} (valid 1 hour, copied to the clipboard). Send it to them privately:`, link);
    } catch (err) { toast(err.message, 'error'); }
  };
  const change = async (id, role) => {
    try { await api(`/auth/users/${id}/role`, { method: 'PATCH', body: { role } }); toast('Role updated'); }
    catch (err) { toast(err.message, 'error'); }
    state.reload();
  };
  return (
    <>
      <ModuleTitle>User Management</ModuleTitle>
      <div className="seg-group" role="tablist">{[['users', 'Users'], ['events', 'Account events']].map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'seg-on' : 'seg'} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === 'events' ? <Events /> : <Async state={state}>{(users) => (
        <div className="card overflow-x-auto !p-0">
          <table className="stack w-full">
            <thead><tr>{['Name', 'Email', 'Role', 'Joined', 'Last login', 'Logins', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}><td className="td main font-medium">{u.name}</td><td className="td main">{u.email}</td>
                <td className="td"><select className="input !w-52" aria-label={`Role of ${u.name}`} value={u.role} disabled={u.id === user.id} onChange={(e) => change(u.id, e.target.value)}>
                  <option value="ADMIN">Admin</option><option value="QA_ENGINEER">QA Engineer</option><option value="AUTOMATION_ENGINEER">Automation Engineer</option><option value="VIEWER">Viewer</option>
                </select></td>
                <td className="td whitespace-nowrap" data-label="Joined">{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="td whitespace-nowrap" data-label="Last login">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}</td>
                <td className="td" data-label="Logins">{u.loginCount}</td>
                <td className="td">{u.id !== user.id && <button className="btn btn-sm" onClick={() => resetLink(u)}>Reset link</button>}{u.id !== user.id && u.twoFactorOn && <button className="btn btn-sm mt-1" onClick={() => stopCodes(u)}>Switch off two-step login</button>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}</Async>}
    </>
  );
}
