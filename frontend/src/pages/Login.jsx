import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Logo } from '../components/Logo.jsx';
import { Field, WakingNotice, formData } from '../components/ui.jsx';

export default function Login({ onLogin, waking = false, session }) {
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const navigate = useNavigate();
  // Fetch the dashboard's code while the person types, so it opens at once after login.
  useEffect(() => { const t = setTimeout(() => import('./Dashboard.jsx').catch(() => {}), 1500); return () => clearTimeout(t); }, []);

  const submit = async (e) => {
    const body = formData(e);
    setBusy(true); setError('');
    try {
      if (waking) { const user = await session.current; if (user) return; } // sent as soon as the server is up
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

  const title = mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Reset your password' : 'Create your account';
  const sub = mode === 'login' ? '' : mode === 'forgot' ? 'Get a link to choose a new one' : '';
  return (
    <div className="login-bg flex min-h-screen flex-col px-5 py-6 sm:px-10 sm:py-8 lg:px-16 xl:px-24">
      <header className="mx-auto w-full max-w-[76rem]"><Logo large /></header>
      <main className="mx-auto grid w-full max-w-[76rem] flex-1 content-start justify-items-center gap-x-20 pb-10 pt-[9vh] lg:content-center lg:items-center lg:py-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:justify-items-start">
        <div className="hidden space-y-6 lg:block">
          <h2 className="max-w-[13ch] text-balance text-[clamp(44px,5vw,72px)] font-semibold leading-[1.04] tracking-[-0.035em]">See what’s tested, and what isn’t.</h2>
          <p className="max-w-[30rem] text-base leading-relaxed">Trace every requirement to its tests, bugs and results. API, performance and security testing are in the same place, with an AI assistant that knows your project.</p>
        </div>
        <form onSubmit={submit} className="w-full max-w-[24rem] space-y-4">
          <p className="font-display text-base font-semibold text-[color:var(--heading)] lg:hidden">See what’s tested, and what isn’t.</p>
          <div className="pb-1"><h1 className="!text-[28px] !leading-9">{title}</h1>{sub && <p className="mt-1 text-sm text-2">{sub}</p>}</div>
          {waking && <WakingNotice />}
          {mode === 'register' && <Field name="name" label="Name" required minLength={2} autoComplete="name" />}
          <Field name="email" label="Email" type="email" required autoComplete="email" />
          {mode !== 'forgot' && <Field name="password" label="Password" type="password" required minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
          {mode === 'register' && <p className="-mt-2 text-xs">At least 8 characters, with letters and numbers.</p>}
          {sent && <p role="status" className="callout tone-pass">{sent}</p>}
          {error && <p role="alert" className="callout tone-fail text-fail">{error}</p>}
          <button className="btn-primary w-full !py-2.5" disabled={busy}>{busy ? (waking ? 'Waiting for TestPilot to start…' : 'Please wait…') : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset link' : 'Register'}</button>
          {mode === 'login' && <button type="button" className="w-full text-sm text-2 hover:underline" onClick={() => { setMode('forgot'); setError(''); setSent(''); }}>Forgot password?</button>}
          <p className="pt-1 text-center text-sm">
            <button type="button" className="font-medium text-brand hover:underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setSent(''); }}>
              {mode === 'login' ? 'New here? Create an account' : 'Back to log in'}
            </button>
          </p>
        </form>
      </main>
      <footer className="mx-auto w-full max-w-[76rem] text-xs">© {new Date().getFullYear()} Mayuri Chatap · TestPilot AI</footer>
    </div>
  );
}
