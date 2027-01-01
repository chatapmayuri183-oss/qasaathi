import { useState } from 'react';
import { Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { api, upload } from '../lib/api.js';
import { useUi } from './ui.jsx';

export const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.log,.csv,.json,.md,.har,.xml';
/** A pasted picture is always called image.png, so it gets a name with the time instead. */
export const fileNameOf = (file) => (file.name === 'image.png' ? `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png` : file.name);
const fmtSize = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

/** Files of a bug or a test result: pick them, or paste a screenshot with Ctrl+V. */
export default function Attachments({ path, files: existing, what = 'bug', readOnly, onChange }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const send = async (files) => {
    if (!files.length) return;
    setBusy(true);
    let done = 0;
    for (const file of files) {
      try { await upload(`${path}/attachments`, file, fileNameOf(file)); done += 1; }
      catch (err) { toast(err.message, 'error'); }
    }
    setBusy(false);
    if (done) { toast(`${done} file${done > 1 ? 's' : ''} attached`); onChange(); }
  };
  const remove = async (a) => {
    if (!(await confirm(`Delete ${a.fileName}?`))) return;
    try { await api(`${path}/attachments/${a.id}`, { method: 'DELETE' }); onChange(); } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <div className="space-y-2" onPaste={readOnly ? undefined : (e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); send(files); } }}>
      <h3 className="font-semibold">Attachments ({existing.length})</h3>
      {existing.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="attachments">
          {existing.map((a) => (
            <figure key={a.id} className="tile text-xs">
              {a.mimeType.startsWith('image/')
                ? <a href={`/api${path}/attachments/${a.id}`} target="_blank" rel="noreferrer"><img src={`/api${path}/attachments/${a.id}`} alt={a.fileName} className="h-24 w-full rounded object-cover" /></a>
                : <div className="flex h-24 items-center justify-center rounded-lg surface-2 text-brand"><FileText size={32} /></div>}
              <figcaption className="mt-1 truncate" title={a.fileName}>{a.fileName}</figcaption>
              <p className="text-2">{fmtSize(a.size)} · {a.uploadedBy.name}</p>
              <div className="mt-1 flex gap-1">
                <a className="btn btn-sm !px-2" href={`/api${path}/attachments/${a.id}?download=1`} download={a.fileName} aria-label={`Download ${a.fileName}`}><Download size={12} /></a>
                {!readOnly && <button className="btn-danger btn-sm !px-2" onClick={() => remove(a)} aria-label={`Delete ${a.fileName}`}><Trash2 size={12} /></button>}
              </div>
            </figure>
          ))}
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-2">
          <label className="btn cursor-pointer"><Paperclip size={14} />{busy ? 'Uploading…' : 'Attach files'}
            <input type="file" multiple className="sr-only" disabled={busy} aria-label="Attach files"
              accept={ACCEPT}
              onChange={(e) => { send([...e.target.files]); e.target.value = ''; }} /></label>
          <span>or click here and press Ctrl+V to paste a screenshot · PNG, JPEG, GIF, WebP, PDF, text · 5 MB each, 10 per {what}</span>
        </div>
      )}
    </div>
  );
}
