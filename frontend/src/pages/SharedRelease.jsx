import { useParams } from 'react-router-dom';
import { Logo } from '../components/Logo.jsx';
import Readiness from '../components/Readiness.jsx';
import { Async, useLoad } from '../components/ui.jsx';
import { dateTime, dateOnly } from '../lib/api.js';

/** The read-only page behind a shared link. It needs no account and shows nothing else of the project. */
export default function SharedRelease() {
  const { token } = useParams();
  const state = useLoad(`/share/releases/${encodeURIComponent(token)}`);
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-theme px-4 py-3 sm:px-6"><Logo /><span className="text-sm text-2">Read-only page</span></header>
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <Async state={state}>{(r) => (
          <>
            <div><h1 className="page-title">{r.project.name}, release {r.release.name}</h1><p className="text-sm text-2">{r.release.targetDate && `Planned for ${dateOnly(r.release.targetDate)}. `}Live numbers from {dateTime(r.generatedAt)}.</p></div>
            <Readiness data={r} />
          </>
        )}</Async>
      </main>
    </div>
  );
}
