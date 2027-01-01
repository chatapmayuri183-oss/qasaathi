import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { CircleAlert, CircleCheck, Ellipsis, Inbox, SlidersHorizontal } from 'lucide-react';
import { api, label } from '../lib/api.js';
import { clearDraft, hasUnsaved, restoreDraft, saveDraft } from '../lib/drafts.js';
import { navItem } from '../lib/nav.js';

const UiContext = createContext(null);
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [question, setQuestion] = useState(null);
  const toast = useCallback((message, type = 'success') => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'success' ? 4500 : 9000);
  }, []);
  const confirm = useCallback((message, action = 'Confirm') => new Promise((resolve) => setQuestion({ message, action, resolve })), []);
  const answer = (value) => { question.resolve(value); setQuestion(null); };

  return (
    <UiContext.Provider value={{ toast, confirm }}>
      {children}
      {question && (
        <Modal title="Please confirm" onClose={() => answer(false)}>
          <p className="mb-4 text-sm">{question.message}</p>
          <div className="flex justify-end gap-2">
            <button className="btn" onClick={() => answer(false)}>Cancel</button>
            <button className="btn-danger-solid" onClick={() => answer(true)}>{question.action}</button>
          </div>
        </Modal>
      )}
      <div className="fixed bottom-4 right-4 left-4 z-50 flex flex-col items-end gap-2 sm:left-auto" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role="status" className="flex w-full max-w-sm items-start gap-2.5 rounded-xl border border-theme px-4 py-3 text-sm"
            style={{ background: 'var(--card)', color: 'var(--text)', boxShadow: 'var(--shadow-lg)', animation: 'tp-toast .18s ease-out' }}>
            {t.type !== 'success' ? <CircleAlert size={19} className={`mt-px shrink-0 ${t.type === 'warn' ? 'text-warn' : 'text-fail'}`} aria-hidden="true" /> : <CircleCheck size={19} className="mt-px shrink-0 text-pass" aria-hidden="true" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </UiContext.Provider>
  );
}

/**
 * `draft`: a name for the form inside. What is typed is kept if the login expires, and put back when the form opens again.
 * `dirty`: for windows without a <form>, true while there is something unsaved.
 */
export function Modal({ title, children, onClose, draft, dirty = false, wide = false }) {
  const ref = useRef(null);
  const saving = useRef(false);
  const [restored, setRestored] = useState(false);
  const [round, setRound] = useState(0);
  const { confirm } = useUi();
  useEffect(() => { ref.current.showModal(); }, []);
  useEffect(() => {
    const form = draft && ref.current.querySelector('form');
    if (!form) return undefined;
    if (round === 0 && restoreDraft(draft, form)) setRestored(true);
    const onInput = () => { saving.current = false; setTimeout(() => !saving.current && saveDraft(draft, form)); }; // after React updated the fields
    const onSubmit = () => { saving.current = true; };
    form.addEventListener('input', onInput);
    form.addEventListener('submit', onSubmit);
    return () => { form.removeEventListener('input', onInput); form.removeEventListener('submit', onSubmit); };
  }, [draft, round]);
  // The form went away after it was sent, so it was saved and the copy is no longer needed.
  useEffect(() => () => { if (draft && saving.current) clearDraft(draft); }, [draft]);

  const close = async () => {
    if ((dirty || hasUnsaved(ref.current)) && !(await confirm('Close without saving? What you typed will be lost.', 'Discard'))) return;
    if (draft) clearDraft(draft);
    onClose();
  };
  const startAgain = () => { clearDraft(draft); setRestored(false); setRound((n) => n + 1); };
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); close(); }}
      className={`tp-modal m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] ${wide ? 'max-w-4xl' : 'max-w-2xl'} overflow-y-auto rounded-2xl p-5 sm:p-6`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <button type="button" className="btn-ghost !p-1.5" onClick={close} aria-label="Close">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
      {restored && (
        <p role="status" className="callout mb-4 flex flex-wrap items-center gap-2 text-sm">Your unsaved text from before was put back.
          <button type="button" className="btn btn-sm ml-auto" onClick={startAgain}>Start again</button></p>
      )}
      <div key={round}>{children}</div>
    </dialog>
  );
}

/** Loads data and exposes loading/error/reload. A stale response never overwrites a newer one. */
export function useLoad(path) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const latest = useRef(0);
  // reload always asks for the address on screen now, also when it is called after a slow save started on an older one.
  const current = useRef(path);
  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await api(current.current);
      if (id === latest.current) setState({ loading: false, data, error: null });
    } catch (e) {
      if (id === latest.current) setState({ loading: false, data: null, error: e.message });
    }
  }, []);
  useEffect(() => { current.current = path; setState((s) => ({ ...s, loading: true })); reload(); }, [path, reload]);
  return { ...state, reload };
}

export function Async({ state, empty, isEmpty, children }) {
  if (state.error) return <div role="alert" className="callout tone-fail flex flex-wrap items-center gap-2 text-fail">{state.error} <button className="btn ml-auto" onClick={state.reload}>Retry</button></div>;
  if (!state.data) return (
    <div className="card space-y-3" aria-busy="true"><span className="sr-only">Loading…</span>
      {[70, 90, 55].map((w) => <div key={w} className="h-3 animate-pulse rounded surface-2" style={{ width: `${w}%` }} />)}
    </div>
  );
  if (isEmpty?.(state.data)) return <div className="card !p-0"><EmptyState>{empty}</EmptyState></div>;
  return children(state.data);
}

/** Shown while the free server starts after a quiet spell. */
export const WakingNotice = () => (
  <div role="status" className="callout tone-info">
    <p className="font-semibold text-[color:var(--heading)]">QASaathi is starting up</p>
    <p className="text-2">It rests when nobody is using it. This takes up to a minute, and only the first time.</p>
    <span className="mt-2.5 block h-1 overflow-hidden rounded-full surface-2" aria-hidden="true"><span className="block h-full w-1/3 rounded-full" style={{ background: 'var(--sea)', animation: 'tp-wait 1.6s ease-in-out infinite' }} /></span>
  </div>
);

/** Red star for mandatory fields. Hidden from screen readers: the input itself says "required". */
export const RequiredMark = () => <span aria-hidden="true" className="ml-0.5 font-semibold" style={{ color: 'var(--danger)' }}>*</span>;

/** Password box with an eye button to show or hide what was typed. */
export function PasswordInput({ className = 'input', ...props }) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={show ? 'text' : 'password'} className={`${className} !pr-10`} />
      <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-2 hover:text-[color:var(--text)]">
        {show
          ? <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.7 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-2.2 3.3M6.6 6.6C4.3 8 2.7 10.2 2 12c1 2.5 5 7 10 7 1.8 0 3.4-.6 4.8-1.4" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></svg>
          : <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>}
      </button>
    </span>
  );
}

export function Field({ name, label: text, as: Tag = 'input', options, ...props }) {
  const autoId = useId();
  const caption = <>{text}{props.required && <RequiredMark />}</>;
  // Password: the label points at the input by id, so the eye button is not read as part of the field's name.
  if (Tag === 'input' && props.type === 'password' && !options) {
    const id = props.id || autoId;
    return (
      <div className="block text-sm">
        <label htmlFor={id} className="label-text mb-1 block">{caption}</label>
        <PasswordInput id={id} name={name} {...props} />
      </div>
    );
  }
  return (
    <label className="block text-sm">
      <span className="label-text mb-1 block">{caption}</span>
      {options ? (
        <select name={name} className="input" {...props}>
          {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? label(o)}</option>)}
        </select>
      ) : <Tag name={name} className="input" {...(Tag === 'textarea' && { rows: 3 })} {...props} />}
    </label>
  );
}

export const formData = (event) => { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget)); };

// Status tones come from the design tokens, so they match in every theme and on every page.
const TONE_OF = { PASSED: 'pass', VERIFIED: 'pass', CLOSED: 'pass', ACTIVE: 'pass', DONE: 'pass', COMPLETED: 'pass', COVERED: 'pass', READY: 'pass',
  FAILED: 'fail', CRITICAL: 'fail', REOPENED: 'fail', ERROR: 'fail', NOT_READABLE: 'fail',
  BLOCKED: 'warn', HIGH: 'warn', P0: 'navy', RETEST: 'warn', WARNING: 'warn',
  IN_PROGRESS: 'info', RUNNING: 'info', QUEUED: 'info', OPEN: 'info', ASSIGNED: 'info', FIXED: 'info', NEW: 'info', MEDIUM: 'info', SKIPPED: 'skip' };
export const Badge = ({ value }) => (
  <span className={`tag tone-${TONE_OF[value] || 'neutral'} ${value === 'P0' ? '!font-bold' : ''}`}>
    <span className="size-1.5 rounded-full" style={{ background: 'var(--tone-fill)' }} aria-hidden="true" />{/^P\d$/.test(value) ? value : label(value)}
  </span>
);

/** Icon on a soft square in a module or status colour. */
export const IconChip = ({ icon: Icon, color = 'var(--brand)', size = 40 }) => (
  <span className="chip" style={{ width: size, height: size, '--chip': color }} aria-hidden="true"><Icon size={Math.round(size * 0.48)} strokeWidth={1.9} /></span>
);

/** Card heading: icon, title and an optional link or note on the right. */
export const CardTitle = ({ icon: Icon, children, right }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
    <h2 className="flex items-center gap-2.5 text-base font-semibold">{Icon && <Icon size={18} className="text-brand" aria-hidden="true" />}{children}</h2>{right}
  </div>
);

/** Chart legend words use the normal text colour; the dot beside them carries the series colour. */
export const legendText = (value) => <span style={{ color: 'var(--text-2)' }}>{value}</span>;

/** What to show when a list has nothing in it yet. */
export const EmptyState = ({ icon: Icon = Inbox, children }) => (
  <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-2"><IconChip icon={Icon} size={48} color="var(--module, var(--brand))" /><div className="max-w-sm">{children}</div></div>
);

const TitleChip = ({ icon: Icon }) => (
  <span className="chip-solid size-11" aria-hidden="true"><Icon size={21} /></span>
);

/** Page title with a module colour and an optional subtitle and actions. */
export const PageHeader = ({ icon: Icon, title, subtitle, children }) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex min-w-0 items-center gap-3.5">
      {Icon && <TitleChip icon={Icon} />}
      <div className="min-w-0"><h1 className="page-title">{title}</h1>{subtitle && <p className="text-sm text-2">{subtitle}</p>}</div>
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);

/**
 * The "⋯" menu at the end of a table row, for everything except the row's main action.
 * items: [{ label, onClick or href, icon, danger, download }]. Empty values are skipped. It opens on top of the page, so a scrolling table never cuts it off.
 */
export function RowMenu({ label: name, items }) {
  const [at, setAt] = useState(null); // position while open
  const button = useRef(null);
  const menu = useRef(null);
  const shown = items.filter(Boolean);
  const close = (focus = true) => { setAt(null); if (focus) button.current?.focus(); };
  const toggle = () => {
    if (at) return close();
    const r = button.current.getBoundingClientRect();
    const height = shown.length * 38 + 14;
    const up = r.bottom + height > window.innerHeight && r.top > height;
    return setAt({ right: Math.max(8, document.documentElement.clientWidth - r.right), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
  };
  useEffect(() => {
    if (!at) return undefined;
    menu.current.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
    const top = button.current.getBoundingClientRect().top;
    const outside = (e) => { if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) close(false); };
    const away = () => close(false);
    const scrolled = () => { if (!button.current || Math.abs(button.current.getBoundingClientRect().top - top) > 4) close(false); };
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('mousedown', outside); window.removeEventListener('scroll', scrolled, true); window.removeEventListener('resize', away); };
  }, [at]);
  const onKeyDown = (e) => {
    const all = [...menu.current.querySelectorAll('[role="menuitem"]')];
    const i = all.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[to].focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Tab') close();
  };
  if (!shown.length) return null;
  return (
    <>
      <button ref={button} type="button" className="btn-ghost btn-sm !px-2" onClick={toggle} aria-label={`More actions for ${name}`} title="More actions" aria-haspopup="menu" aria-expanded={!!at}><Ellipsis size={18} /></button>
      {at && createPortal(
        <div ref={menu} role="menu" aria-label={`Actions for ${name}`} className="pop fixed z-50 min-w-44 popover" style={at} onKeyDown={onKeyDown}>
          {shown.map(({ label: text, icon: Icon, onClick, href, danger, download }) => {
            const props = { role: 'menuitem', className: `flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm outline-none hover:bg-[var(--nav-hover)] focus:bg-[var(--nav-hover)] ${danger ? 'mt-1 border-t border-theme hover:text-fail focus:text-fail' : ''}` };
            const body = <>{Icon && <Icon size={16} className="shrink-0" aria-hidden="true" />}{text}</>;
            return href
              ? <a key={text} {...props} href={href} download={download} onClick={() => close(false)}>{body}</a>
              : <button key={text} type="button" {...props} onClick={() => { close(); onClick(); }}>{body}</button>;
          })}
        </div>, document.body)}
    </>
  );
}

/**
 * Search box and filters above a list. On a phone the filters wait behind one button, so the list starts near the top.
 * search: the search input. active: how many filters are set.
 */
export function FilterBar({ search, active = 0, columns = 'sm:grid-cols-3', children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)_auto] gap-2 ${columns}`}>
      {search}
      <button type="button" className="btn sm:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id}><SlidersHorizontal size={16} />Filters{active > 0 && ` (${active})`}</button>
      <div id={id} className={`col-span-2 grid gap-2 sm:contents ${open ? '' : 'max-sm:hidden'}`}>{children}</div>
    </div>
  );
}

export const Pager = ({ data, onPage }) => (
  <div className="flex items-center justify-between text-sm text-2">
    <span>{data.total} total</span>
    <div className="flex items-center gap-2">
      <button className="btn" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
      <span>Page {data.page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
      <button className="btn" disabled={data.page * data.pageSize >= data.total} onClick={() => onPage(data.page + 1)}>Next</button>
    </div>
  </div>
);

/** Page heading with the current module's icon and colour (from the navigation list). */
export function ModuleTitle({ children, className = '' }) {
  const item = navItem(useLocation().pathname);
  return (
    <h1 className={`page-title flex min-w-0 items-center gap-3.5 ${className}`}>
      {item?.icon && <TitleChip icon={item.icon} />}
      <span className="min-w-0">{children}</span>
    </h1>
  );
}
