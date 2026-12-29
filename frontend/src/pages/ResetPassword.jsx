import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { FlightRoute } from '../components/FlightArt.jsx';
import { Field, formData } from '../components/ui.jsx';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState({ busy: false, error: '', done: false });
  const submit = async (e) => {
    const { password, confirm } = formData(e);
    if (password !== confirm) { setState({ busy: false, error: 'The passwords do not match', done: false }); return; }
    setState({ busy: true, error: '', done: false });
    try { await api('/auth/reset-password', { method: 'POST', body: { token, password } }); setState({ busy: false, error: '', done: true }); }
    catch (err) { setState({ busy: false, error: err.message, done: false }); }
  };
  return (
    <div className="hero flex min-h-screen items-center justify-center p-4">
      <FlightRoute className="absolute inset-0 size-full" labels={false} />
      <div className="card relative w-full max-w-md space-y-3 text-[color:var(--text)]">
        <h1 className="text-[26px] font-semibold tracking-tight">Choose a new password</h1>
        {state.done ? (
          <p className="text-sm" role="status">Your password was changed. <Link className="link" to="/login">Log in</Link></p>
        ) : !token ? (
          <p className="text-sm text-fail">This link is incomplete. Ask for a new reset link on the login page.</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <Field name="password" label="New password (8+ characters, letters and numbers)" type="password" required minLength={8} autoComplete="new-password" />
            <Field name="confirm" label="Repeat the new password" type="password" required minLength={8} autoComplete="new-password" />
            {state.error && <p role="alert" className="text-sm text-fail">{state.error}</p>}
            <button className="btn-primary w-full" disabled={state.busy}>{state.busy ? 'Saving…' : 'Change password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
