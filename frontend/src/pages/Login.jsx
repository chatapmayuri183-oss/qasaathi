import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { FlightBanner, FlightRoute } from '../components/FlightArt.jsx';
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
    <div className="grid min-h-screen lg:grid-cols-[1.15fr_1fr]" style={{ background: 'var(--card)' }}>
      <aside className="hero hidden min-h-screen lg:flex lg:flex-col">
        <FlightRoute className="absolute inset-x-0 bottom-0 aspect-[720/420] w-full" />
        <div className="relative flex flex-1 flex-col px-12 pb-6 pt-10 xl:px-16">
          <Logo light />
          <div className="mt-[7vh] max-w-lg space-y-4">
            <h2 className="text-[clamp(30px,3vw,42px)] font-semibold leading-[1.12] tracking-tight !text-white">All your software testing in one place.</h2>
            <p className="max-w-md text-[15px] text-white/85">Requirements, test cases, bugs, API, automation, performance and security testing, with an AI assistant that knows your project.</p>
          </div>
          <p className="mt-auto text-xs text-white/85">© {new Date().getFullYear()} Mayuri Chatap · TestPilot AI</p>
        </div>
      </aside>
      <div className="flex flex-col items-center lg:justify-center lg:p-8">
        <div className="hero mb-8 h-44 w-full shrink-0 sm:h-56 lg:hidden" aria-hidden="true"><FlightBanner className="absolute inset-0 size-full" /></div>
        <form onSubmit={submit} className="w-full max-w-[25rem] space-y-4 px-5 pb-10 lg:px-0 lg:pb-0">
          <div className="mb-6"><Logo /></div>
          <div><h1 className="text-[28px] font-semibold leading-9 tracking-tight">{title}</h1><p className="mt-1 text-sm text-2">{sub}</p></div>
          {mode === 'register' && <Field name="name" label="Name" required minLength={2} autoComplete="name" />}
          <Field name="email" label="Email" type="email" required autoComplete="email" />
          {mode !== 'forgot' && <Field name="password" label="Password" type="password" required minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
          {mode === 'register' && <p className="-mt-2 text-xs text-2">At least 8 characters, with letters and numbers.</p>}
          {sent && <p role="status" className="callout tone-pass">{sent}</p>}
          {error && <p role="alert" className="callout tone-fail text-fail">{error}</p>}
          <button className="btn-primary w-full !py-2.5" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset link' : 'Register'}</button>
          {mode === 'login' && <button type="button" className="w-full text-sm text-2 hover:underline" onClick={() => { setMode('forgot'); setError(''); setSent(''); }}>Forgot password?</button>}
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
    <span className={`font-display text-lg font-semibold tracking-tight ${light ? '' : 'text-[color:var(--heading)]'}`}>TestPilot <span className={light ? 'text-white/80' : 'text-brand'}>AI</span></span>
  </span>
);
