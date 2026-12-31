import { download } from '../lib/exporters.js';

/** Shown once. Each code replaces the phone one time. */
export default function RecoveryCodes({ codes, onDone }) {
  const text = `Plimsure recovery codes\nEach code works once instead of the code from your phone.\n\n${codes.join('\n')}\n`;
  return (
    <div className="callout space-y-3 text-sm" role="status">
      <p><b>Save these recovery codes now.</b> They are not shown again. If you lose your phone, each of them lets you log in once.</p>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono" data-testid="recovery-codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-sm" onClick={() => download(new Blob([text], { type: 'text/plain' }), 'plimsure-recovery-codes.txt')}>Download</button>
        <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard.writeText(text)}>Copy</button><button type="button" className="btn-primary btn-sm" onClick={onDone}>I saved them</button></div>
    </div>
  );
}
