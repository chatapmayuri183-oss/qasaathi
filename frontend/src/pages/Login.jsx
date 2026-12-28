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

  const title = mode === 'login' ? 'Welcome back' : mode === 'forgot' ? 'Reset your password' : 'Create your account';
  const sub = mode === 'login' ? 'Log in to your workspace' : mode === 'forgot' ? 'Get a link to reset your password' : 'Start testing smarter in a minute';
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden p-10 text-white lg:flex lg:flex-col lg:justify-between" style={{ background: 'linear-gradient(150deg, #312E81 0%, #4F46E5 48%, #0F8B83 100%)' }}>
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
        <div className="absolute -bottom-32 -left-20 size-96 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <Logo light />
        <div className="relative max-w-md space-y-5">
          <h2 className="text-[34px] font-semibold leading-tight tracking-tight !text-white">All your software testing in one place.</h2>
          <p className="text-white/80">Requirements, test cases, bugs, API, automation, performance and security testing, with an AI assistant that knows your project.</p>
          <ul className="grid grid-cols-2 gap-3 text-sm">
            {['AI test case generation', 'Traceability matrix', 'Playwright automation', 'k6 performance', 'API testing', 'Security lab'].map((f) => (
              <li key={f} className="flex items-center gap-2 text-white/90"><span className="grid size-5 place-items-center rounded-full bg-white/20 text-[11px]">✓</span>{f}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} Mayuri Chatap · TestPilot AI</p>
      </aside>
      <div className="flex items-center justify-center p-4 sm:p-8">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div className="mb-6 lg:hidden"><Logo /></div>
          <div><h1 className="text-[26px] font-semibold tracking-tight">{title}</h1><p className="text-sm text-slate-500">{sub}</p></div>
          {mode === 'register' && <Field name="name" label="Name" required minLength={2} autoComplete="name" />}
          <Field name="email" label="Email" type="email" required autoComplete="email" />
          {mode !== 'forgot' && <Field name="password" label="Password" type="password" required minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
          {mode === 'register' && <p className="-mt-2 text-xs text-slate-500">At least 8 characters, with letters and numbers.</p>}
          {sent && <p role="status" className="rounded-lg p-3 text-sm" style={{ color: 'var(--success)', background: 'color-mix(in oklab, var(--success) 10%, transparent)' }}>{sent}</p>}
          {error && <p role="alert" className="rounded-lg p-3 text-sm" style={{ color: 'var(--danger)', background: 'color-mix(in oklab, var(--danger) 10%, transparent)' }}>{error}</p>}
          <button className="btn-primary w-full !py-2.5" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset link' : 'Register'}</button>
          {mode === 'login' && <button type="button" className="w-full text-sm text-slate-500 hover:underline" onClick={() => { setMode('forgot'); setError(''); setSent(''); }}>Forgot password?</button>}
          <p className="border-t border-theme pt-4 text-center text-sm">
            <button type="button" className="font-medium text-brand hover:underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setSent(''); }}>
              {mode === 'login' ? 'New here? Create an account' : 'Back to log in'}
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}

const Logo = ({ light = false }) => (
  <span className="relative flex items-center gap-2.5">
    <span className={`grid size-9 place-items-center rounded-xl ${light ? 'bg-white/15 ring-1 ring-white/25' : 'text-white'}`} style={light ? undefined : { background: 'linear-gradient(135deg, var(--brand-btn), var(--teal))' }} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 13l5 5L20 7" /></svg>
    </span>
    <span className="text-lg font-semibold tracking-tight">TestPilot <span className={light ? 'text-white/80' : 'text-brand'}>AI</span></span>
  </span>
);
