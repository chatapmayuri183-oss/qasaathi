import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Logo } from '../components/Logo.jsx';
import { Field, WakingNotice, formData } from '../components/ui.jsx';

const SSO_PROBLEMS = {
  connect: 'There is already an account with this email. Log in with your password once, then connect your company account under Settings.',
  domain: 'This QASaathi accepts only company addresses of its own team.',
  unverified: 'Your company account did not confirm your email address, so it cannot be used here.',
  cancelled: 'The sign-in was cancelled.', expired: 'The sign-in took too long or was opened in another tab. Please try again.',
  unavailable: 'The company sign-in does not answer right now. Please try again in a minute.',
};

export default function Login({ onLogin, waking = false, session }) {
  const from = useLocation().state; // an invitation already knows the email
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState(params.get('step') === 'code' ? 'code' : from?.mode || 'login');
  const problem = params.get('sso');
  const [error, setError] = useState(problem ? SSO_PROBLEMS[problem] || 'The company sign-in did not work. Please try again.' : '');
  const [sso, setSso] = useState([]);
  // The answer of the company sign-in is read once, and a refresh should not show it again.
  useEffect(() => { if (params.size) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!waking) api('/auth/options').then((d) => setSso(d.sso)).catch(() => {}); }, [waking]);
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
      const user = await api(mode === 'code' ? '/auth/login/code' : `/auth/${mode}`, { method: 'POST', body });
      if (user.needsCode) { setMode('code'); setBusy(false); return; }
      onLogin(user); navigate('/');
    } catch (err) { setError(err.message); setBusy(false); }
  };

  const title = mode === 'code' ? 'Enter your code' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Reset your password' : 'Create your account';
  const sub = mode === 'code' ? 'Open your authenticator app and type the 6 digits it shows for QASaathi. No phone? Use one of your recovery codes.' : mode === 'login' ? '' : mode === 'forgot' ? 'Get a link to choose a new one' : '';
  return (
    <div className="login-bg flex min-h-screen flex-col px-5 py-6 sm:px-10 sm:py-8 lg:px-16 xl:px-24">
      <header className="mx-auto w-full max-w-[76rem]"><Logo large /></header>
      <main className="mx-auto grid w-full max-w-[76rem] flex-1 content-start justify-items-center gap-x-20 pb-10 pt-[9vh] lg:content-center lg:items-center lg:py-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:justify-items-start">
        <div className="hidden space-y-6 lg:block">
          <h2 className="max-w-[12ch] text-balance text-[clamp(44px,5vw,72px)] font-semibold leading-[1.04] tracking-[-0.035em]">Plan. Test. Track. Release.</h2>
          <p className="max-w-[30rem] text-base leading-relaxed">Saathi means companion. QASaathi stays with your team through the whole testing cycle, from the first requirement to the release decision, with an AI assistant that knows your project.</p>
        </div>
        <form onSubmit={submit} className="w-full max-w-[24rem] space-y-4">
          <p className="font-display text-base font-semibold text-[color:var(--heading)] lg:hidden">Plan. Test. Track. Release.</p>
          <div className="pb-1"><h1 className="!text-[28px] !leading-9">{title}</h1>{sub && <p className="mt-1 text-sm text-2">{sub}</p>}</div>
          {waking && <WakingNotice />}
          {mode === 'register' && <Field name="name" label="Name" required minLength={2} autoComplete="name" />}
          {mode === 'code' ? <Field name="code" label="Code" required autoFocus autoComplete="one-time-code" minLength={6} maxLength={12} /> : <Field name="email" label="Email" type="email" required autoComplete="email" defaultValue={from?.email} />}
          {!['forgot', 'code'].includes(mode) && <Field name="password" label="Password" type="password" required minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
          {mode === 'register' && <p className="-mt-2 text-xs">At least 8 characters, with letters and numbers.</p>}
          {sent && <p role="status" className="callout tone-pass">{sent}</p>}
          {error && <p role="alert" className="callout tone-fail text-fail">{error}</p>}
          <button className="btn-primary w-full !py-2.5" disabled={busy}>{busy ? (waking ? 'Waiting for QASaathi to start…' : 'Please wait…') : ['login', 'code'].includes(mode) ? 'Log in' : mode === 'forgot' ? 'Send reset link' : 'Register'}</button>
          {['login', 'register'].includes(mode) && sso.length > 0 && <div className="space-y-2"><p className="text-center text-xs text-2">or</p>{sso.map((p) => <a key={p.id} className="btn w-full justify-center !py-2.5" href={`/api/auth/sso/${p.id}/start`}>Continue with {p.name}</a>)}</div>}
          {mode === 'login' && <button type="button" className="w-full text-sm text-2 hover:underline" onClick={() => { setMode('forgot'); setError(''); setSent(''); }}>Forgot password?</button>}
          <p className="pt-1 text-center text-sm">
            <button type="button" className="font-medium text-brand hover:underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setSent(''); }}>
              {mode === 'login' ? 'New here? Create an account' : 'Back to log in'}
            </button>
          </p>
        </form>
      </main>
      <footer className="mx-auto w-full max-w-[76rem] text-xs">© {new Date().getFullYear()} Mayuri Chatap · QASaathi</footer>
    </div>
  );
}
