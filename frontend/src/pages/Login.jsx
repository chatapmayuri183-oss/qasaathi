import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Field, formData } from '../components/ui.jsx';

export default function Login({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const navigate = useNavigate();

  const submit = async (e) => {
    const body = formData(e);
    setBusy(true); setError('');
    try {
      if (mode === 'forgot') {
        await api('/auth/forgot-password', { method: 'POST', body: { email: body.email } });
        setSent('If that email is registered, we sent a link to reset the password. It works for 1 hour. No email? Ask an admin for a reset link.');
        setBusy(false);
        return;
      }
      const user = await api(`/auth/${mode}`, { method: 'POST', body });
      onLogin(user); navigate('/');
    } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-3">
        <h1 className="text-xl font-bold text-indigo-600">TestPilot AI</h1>
        <p className="text-sm text-slate-500">{mode === 'login' ? 'Log in to your workspace' : mode === 'forgot' ? 'Get a link to reset your password' : 'Create your account'}</p>
        {mode === 'register' && <Field name="name" label="Name" required minLength={2} />}
        <Field name="email" label="Email" type="email" required autoComplete="email" />
        {mode !== 'forgot' && <Field name="password" label="Password" type="password" required minLength={mode === 'register' ? 8 : 1}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
        {sent && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{sent}</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset link' : 'Register'}</button>
        {mode === 'login' && <button type="button" className="w-full text-sm text-slate-500 underline" onClick={() => { setMode('forgot'); setError(''); setSent(''); }}>Forgot password?</button>}
        <button type="button" className="w-full text-sm text-indigo-600 underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setSent(''); }}>
          {mode === 'login' ? 'New here? Create an account' : 'Back to log in'}
        </button>
      </form>
    </div>
  );
}
