import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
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
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-3">
        <h1 className="text-[26px] font-semibold tracking-tight">Choose a new password</h1>
        {state.done ? (
          <p className="text-sm" role="status">Your password was changed. <Link className="text-indigo-600 underline" to="/login">Log in</Link></p>
        ) : !token ? (
          <p className="text-sm text-red-600">This link is incomplete. Ask for a new reset link on the login page.</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <Field name="password" label="New password (8+ characters, letters and numbers)" type="password" required minLength={8} autoComplete="new-password" />
            <Field name="confirm" label="Repeat the new password" type="password" required minLength={8} autoComplete="new-password" />
            {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
            <button className="btn-primary w-full" disabled={state.busy}>{state.busy ? 'Saving…' : 'Change password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
