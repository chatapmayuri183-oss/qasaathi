import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

export default function Users() {
  const state = useLoad('/auth/users');
  const { user } = useApp();
  const { toast } = useUi();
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
      <Async state={state}>{(users) => (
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
                <td className="td">{u.id !== user.id && <button className="btn btn-sm" onClick={() => resetLink(u)}>Reset link</button>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}</Async>
    </>
  );
}
