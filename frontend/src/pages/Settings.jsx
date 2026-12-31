import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import CompanySignIn from '../components/CompanySignIn.jsx';
import TwoStep from '../components/TwoStep.jsx';
import { Async, Field, formData, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

export default function Settings() {
  const { user, setUser } = useApp();
  const { toast } = useUi();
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
    <>
      <ModuleTitle>Settings</ModuleTitle>
      <div className="grid max-w-5xl items-start gap-5 lg:grid-cols-2">
      <section className="card space-y-2 text-sm"><h2 className="text-base font-semibold">Notifications</h2>
        <p className="text-xs text-2">You always see notifications under the bell. Choose which ones also come by email.</p>
        <Async state={notif}>{({ prefs, types, mail }) => (
          <>
            {!mail.configured && <p className="text-xs text-warn">Emails are not switched on yet, so you will only see notifications under the bell.{user.role === 'ADMIN' && <> Admin: add <code>BREVO_API_KEY</code> or the SMTP settings on the server.</>}</p>}
            {Object.entries(types).map(([key, text]) => (
              <label key={key} className="flex items-center gap-2">
                <input type="checkbox" checked={prefs.email[key]} aria-label={`Email: ${text}`} onChange={async (e) => {
                  try { await api('/notifications/preferences', { method: 'PUT', body: { email: { [key]: e.target.checked } } }); notif.reload(); toast('Preferences saved'); }
                  catch (err) { toast(err.message, 'error'); }
                }} />Email me when {text.replace(/^(?!I\b)[A-Z](?![A-Z])/, (c) => c.toLowerCase())}</label>
            ))}
          </>
        )}</Async>
      </section>
      <form onSubmit={profile} className="card space-y-3"><h2 className="text-base font-semibold">Profile</h2>
        <Field name="name" label="Name" required minLength={2} defaultValue={user.name} /><button className="btn-primary">Save profile</button></form>
      <form onSubmit={password} className="card space-y-3"><h2 className="text-base font-semibold">Change password</h2>
        <Field name="currentPassword" label="Current password" type="password" required autoComplete="current-password" />
        <Field name="newPassword" label="New password (8+, letters and numbers)" type="password" required minLength={8} autoComplete="new-password" />
        <button className="btn-primary">Change password</button></form>
      <TwoStep />
      <CompanySignIn />
      </div>
    </>
  );
}
