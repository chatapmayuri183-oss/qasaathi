import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Logo } from '../components/Logo.jsx';
import { roleName } from '../components/Team.jsx';
import { api, store } from '../lib/api.js';
import { rememberPage } from '../lib/drafts.js';
import { useLoad } from '../components/ui.jsx';

/** Opened from an invitation email, logged in or not. */
export default function Invite() {
  const { token } = useParams();
  const invite = useLoad(`/invites/${token}`);
  const [me, setMe] = useState(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  useEffect(() => { api('/auth/me').then(setMe).catch(() => setMe(null)); }, []);
  const i = invite.data;
  const mine = me && i && me.email === i.email;
  const accept = async () => {
    setBusy(true);
    try { const { projectId } = await api(`/invites/${token}/accept`, { method: 'POST' }); store.set('project', projectId); window.location.assign('/'); }
    catch (err) { setError(err.message); setBusy(false); }
  };
  const go = (mode) => { rememberPage(); navigate('/login', { state: { mode, email: i.email } }); }; // comes back here after login
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setMe(null); };
  return (
    <div className="login-bg flex min-h-screen flex-col items-center gap-10 px-5 py-8">
      <Logo large />
      <main className="card w-full max-w-md space-y-4 !p-6 text-sm">
        {invite.error ? <><h1>This invitation does not work</h1><p>{invite.error}</p></> : !i || me === undefined ? <p className="text-2">Loading…</p> : <>
          <h1>Join {i.project.name}</h1>
          <p>You are invited to the project <b>{i.project.key} — {i.project.name}</b> as a <b>{roleName(i.role).toLowerCase()}</b>.</p>
          {error && <p role="alert" className="callout tone-fail text-fail">{error}</p>}
          {mine ? <button className="btn-primary w-full" disabled={busy} onClick={accept}>{busy ? 'Joining…' : 'Join the project'}</button>
            : me ? <><p>You are logged in as {me.email}, but this invitation is for {i.email}.</p><button className="btn w-full" onClick={logout}>Log out and use {i.email}</button></>
              : <><p>The invitation is for {i.email}. {i.registered ? 'Log in to join.' : 'Create your account to join.'}</p>
                <button className="btn-primary w-full" onClick={() => go(i.registered ? 'login' : 'register')}>{i.registered ? 'Log in' : 'Create your account'}</button></>}
        </>}
      </main>
    </div>
  );
}
