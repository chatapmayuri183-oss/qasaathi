import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, label } from '../lib/api.js';

const UiContext = createContext(null);
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [question, setQuestion] = useState(null);
  const toast = useCallback((message, type = 'success') => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const confirm = useCallback((message) => new Promise((resolve) => setQuestion({ message, resolve })), []);
  const answer = (value) => { question.resolve(value); setQuestion(null); };

  return (
    <UiContext.Provider value={{ toast, confirm }}>
      {children}
      {question && (
        <Modal title="Please confirm" onClose={() => answer(false)}>
          <p className="mb-4 text-sm">{question.message}</p>
          <div className="flex justify-end gap-2">
            <button className="btn" onClick={() => answer(false)}>Cancel</button>
            <button className="btn-danger" onClick={() => answer(true)}>Confirm</button>
          </div>
        </Modal>
      )}
      <div className="fixed bottom-4 right-4 z-50 space-y-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role="status" className={`max-w-sm rounded-lg px-4 py-3 text-sm text-white shadow-lg ${t.type === 'error' ? 'bg-red-600' : 'bg-emerald-600'}`}>{t.message}</div>
        ))}
      </div>
    </UiContext.Provider>
  );
}

export function Modal({ title, children, onClose }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 text-slate-900 backdrop:bg-black/50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" className="btn" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {children}
    </dialog>
  );
}

/** Loads data and exposes loading/error/reload. A stale response never overwrites a newer one. */
export function useLoad(path) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await api(path);
      if (id === latest.current) setState({ loading: false, data, error: null });
    } catch (e) {
      if (id === latest.current) setState({ loading: false, data: null, error: e.message });
    }
  }, [path]);
  useEffect(() => { setState((s) => ({ ...s, loading: true })); reload(); }, [reload]);
  return { ...state, reload };
}

export function Async({ state, empty, isEmpty, children }) {
  if (state.error) return <div role="alert" className="card text-sm text-red-600">{state.error} <button className="btn ml-2" onClick={state.reload}>Retry</button></div>;
  if (!state.data) return <div className="card animate-pulse text-sm text-slate-500">Loading…</div>;
  if (isEmpty?.(state.data)) return <div className="card text-center text-sm text-slate-500">{empty}</div>;
  return children(state.data);
}

export const Field = ({ name, label: text, as: Tag = 'input', options, ...props }) => (
  <label className="block text-sm">
    <span className="mb-1 block font-medium">{text}</span>
    {options ? (
      <select name={name} className="input" {...props}>
        {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? label(o)}</option>)}
      </select>
    ) : <Tag name={name} className="input" {...(Tag === 'textarea' && { rows: 3 })} {...props} />}
  </label>
);

export const formData = (event) => { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget)); };

const TONES = {
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  gray: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};
const TONE_OF = { PASSED: 'green', VERIFIED: 'green', CLOSED: 'green', ACTIVE: 'green', FAILED: 'red', CRITICAL: 'red', REOPENED: 'red', P0: 'red',
  BLOCKED: 'amber', HIGH: 'amber', P1: 'amber', RETEST: 'amber' };
export const Badge = ({ value }) => <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONES[TONE_OF[value] || 'gray']}`}>{/^P\d$/.test(value) ? value : label(value)}</span>;

export const Pager = ({ data, onPage }) => (
  <div className="flex items-center justify-between text-sm text-slate-500">
    <span>{data.total} total</span>
    <div className="flex items-center gap-2">
      <button className="btn" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
      <span>Page {data.page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
      <button className="btn" disabled={data.page * data.pageSize >= data.total} onClick={() => onPage(data.page + 1)}>Next</button>
    </div>
  </div>
);
