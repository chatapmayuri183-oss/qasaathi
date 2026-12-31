import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useLoad, useUi } from './ui.jsx';

/** Google, Microsoft or another company account for logging in. Shown only when the server offers one. */
export default function CompanySignIn() {
  const { data, reload } = useLoad('/auth/sso/mine');
  const { toast, confirm } = useUi();
  const [params, setParams] = useSearchParams();
  const problem = params.get('sso');
  useEffect(() => {
    if (!problem) return;
    toast(problem === 'taken' ? 'This company account already opens another Plimsure account.' : problem === 'cancelled' ? 'Nothing was connected.' : 'The company account was not connected. Please try again.', 'error');
    setParams({}, { replace: true });
  }, [problem]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data?.length) return null;
  const link = async (p) => { try { window.location.assign((await api(`/auth/sso/${p.id}/link`, { method: 'POST' })).url); } catch (err) { toast(err.message, 'error'); } };
  const remove = async (p) => {
    if (!(await confirm(`Stop logging in with ${p.name}? Make sure you know your Plimsure password first.`, 'Disconnect'))) return;
    try { await api(`/auth/sso/mine/${p.id}`, { method: 'DELETE' }); reload(); toast(`${p.name} is disconnected`); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <section className="card space-y-3 text-sm" aria-label="Company sign-in"><h2 className="text-base font-semibold">Company sign-in</h2>
      <p className="text-2">Log in with an account you already have. Your password keeps working.</p>
      {data.map((p) => <div key={p.id} className="flex flex-wrap items-center gap-2"><span className="mr-auto min-w-0 break-words"><b>{p.name}</b>{p.linked && <span className="text-2"> · {p.linked.email}</span>}</span>{p.linked ? <button className="btn btn-sm" onClick={() => remove(p)}>Disconnect</button> : <button className="btn btn-sm" onClick={() => link(p)}>Connect</button>}</div>)}
    </section>
  );
}
