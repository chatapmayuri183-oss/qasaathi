import { useState } from 'react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import RecoveryCodes from './RecoveryCodes.jsx';
import { Field, formData, useUi } from './ui.jsx';

const CODE = { name: 'code', required: true, autoComplete: 'one-time-code', minLength: 6, maxLength: 12 };

/** Two-step login: the password, and then a code from the phone. */
export default function TwoStep() {
  const { user, setUser } = useApp();
  const { toast } = useUi();
  const [step, setStep] = useState(null); // 'password', 'scan', 'off' or 'codes'
  const [setup, setSetup] = useState(null); // { secret, picture }
  const [codes, setCodes] = useState(null);
  const send = (path, then) => async (e) => {
    const body = formData(e);
    try { await then(await api(`/auth/two-factor/${path}`, { method: 'POST', body })); } catch (err) { toast(err.message, 'error'); }
  };
  const begin = send('setup', async ({ secret, address }) => {
    const { default: QRCode } = await import('qrcode');
    setSetup({ secret, picture: await QRCode.toDataURL(address, { margin: 1, width: 200 }) }); setStep('scan');
  });
  const confirm = send('enable', (d) => { setUser(d.user); setCodes(d.recoveryCodes); setSetup(null); setStep(null); toast('Two-step login is on'); });
  const off = send('disable', (u) => { setUser(u); setStep(null); toast('Two-step login is off'); });
  const renew = send('recovery-codes', (d) => { setCodes(d.recoveryCodes); setStep(null); });
  const cancel = <button type="button" className="btn" onClick={() => { setStep(null); setSetup(null); }}>Cancel</button>;
  return (
    <section className="card space-y-3 text-sm" aria-label="Two-step login">
      <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto text-base font-semibold">Two-step login</h2><span className={`tag ${user.twoFactorOn ? 'tone-pass' : 'tone-neutral'}`}>{user.twoFactorOn ? 'On' : 'Off'}</span></div>
      <p className="text-2">After your password, Plimsure also asks for a code from your phone. Someone who learns your password still cannot log in.</p>
      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}
      {!step && !codes && (user.twoFactorOn
        ? <div className="flex flex-wrap gap-2"><button className="btn" onClick={() => setStep('codes')}>New recovery codes</button><button className="btn" onClick={() => setStep('off')}>Switch off</button></div>
        : <button className="btn-primary" onClick={() => setStep('password')}>Set up two-step login</button>)}
      {step === 'password' && <form onSubmit={begin} className="space-y-3"><Field name="password" label="Your password" type="password" required autoComplete="current-password" /><div className="flex gap-2"><button className="btn-primary">Continue</button>{cancel}</div></form>}
      {step === 'scan' && <form onSubmit={confirm} className="space-y-3">
        <ol className="list-decimal space-y-2 pl-5"><li>Install a free authenticator app on your phone, for example Google Authenticator or Microsoft Authenticator.</li>
          <li>In the app, add an account and scan this picture.<img src={setup.picture} alt="QR code for your authenticator app" className="my-2 size-44 rounded-lg" /><details><summary className="cursor-pointer text-2">I cannot scan it</summary><p className="mt-1">Type this key in the app: <code className="break-all" data-testid="secret">{setup.secret}</code></p></details></li>
          <li>Type the 6 digits the app shows.</li></ol>
        <Field {...CODE} label="Code from the app" /><div className="flex gap-2"><button className="btn-primary">Switch on</button>{cancel}</div></form>}
      {['off', 'codes'].includes(step) && <form key={step} onSubmit={step === 'off' ? off : renew} className="space-y-3"><Field name="password" label="Your password" type="password" required autoComplete="current-password" /><Field {...CODE} label="Code from the app, or a recovery code" />
        <div className="flex gap-2"><button className={step === 'off' ? 'btn-danger' : 'btn-primary'}>{step === 'off' ? 'Switch off two-step login' : 'Make new codes'}</button>{cancel}</div></form>}
    </section>
  );
}
