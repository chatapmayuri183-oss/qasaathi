import { ThemeSwitcher, useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { Async, Field, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

export default function Settings() {
  const { user, setUser } = useApp();
  const { toast } = useUi();
  const ai = useLoad('/ai/status');
  const notif = useLoad('/notifications/preferences');
  const profile = async (e) => {
    try { setUser(await api('/auth/me', { method: 'PATCH', body: formData(e) })); toast('Profile updated'); }
    catch (err) { toast(err.message, 'error'); }
  };
  const password = async (e) => {
    const body = formData(e); const form = e.currentTarget;
    try { await api('/auth/change-password', { method: 'POST', body }); form.reset(); toast('Password changed'); }
    catch (err) { toast(err.message, 'error'); }
  };
  return (
    <div className="max-w-xl space-y-4">
      <ModuleTitle>Settings</ModuleTitle>
      <section className="card space-y-2"><h2 className="font-semibold">Appearance</h2>
        <p className="text-xs text-slate-500">System follows your computer or phone setting. Your choice is saved in this browser.</p>
        <ThemeSwitcher full /></section>
      <section className="card space-y-1 text-sm"><h2 className="font-semibold">AI assistant</h2>
        <Async state={ai}>{(s) => (s.configured
          ? <p>Connected to <b>{s.label}</b>, model <code>{s.model}</code>{s.fallback && <> · fallback {s.fallback.provider} ({s.fallback.model})</>}.</p>
          : <p className="text-amber-700 dark:text-amber-400">Not set up: {s.reason}.</p>)}</Async>
        <p className="text-xs text-slate-500">Keys live only in backend/.env on the server and are never sent to the browser.</p>
      </section>
      <section className="card space-y-2 text-sm"><h2 className="font-semibold">Notifications</h2>
        <p className="text-xs text-slate-500">You always see notifications under the bell. Choose which ones also come by email.</p>
        <Async state={notif}>{({ prefs, types, mail }) => (
          <>
            {!mail.configured && <p className="text-xs text-amber-700 dark:text-amber-400">Email is not set up on this server (SMTP settings in backend/.env), so only in-app notifications are sent.</p>}
            {Object.entries(types).map(([key, text]) => (
              <label key={key} className="flex items-center gap-2">
                <input type="checkbox" checked={prefs.email[key]} aria-label={`Email: ${text}`} onChange={async (e) => {
                  try { await api('/notifications/preferences', { method: 'PUT', body: { email: { [key]: e.target.checked } } }); notif.reload(); toast('Preferences saved'); }
                  catch (err) { toast(err.message, 'error'); }
                }} />Email me when {text.charAt(0).toLowerCase() + text.slice(1)}</label>
            ))}
          </>
        )}</Async>
      </section>
      <form onSubmit={profile} className="card space-y-3"><h2 className="font-semibold">Profile</h2>
        <Field name="name" label="Name" required minLength={2} defaultValue={user.name} /><button className="btn-primary">Save profile</button></form>
      <form onSubmit={password} className="card space-y-3"><h2 className="font-semibold">Change password</h2>
        <Field name="currentPassword" label="Current password" type="password" required autoComplete="current-password" />
        <Field name="newPassword" label="New password (8+, letters and numbers)" type="password" required minLength={8} autoComplete="new-password" />
        <button className="btn-primary">Change password</button></form>
    </div>
  );
}
