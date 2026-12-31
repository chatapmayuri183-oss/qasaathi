// Keeps what someone typed in a form: a warning before closing it, and a copy that survives a login timeout.
// The copy stays in this browser tab only (sessionStorage) and never includes passwords or files.
const PREFIX = 'tp-draft:';
const session = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* a draft is only a convenience */ } },
  remove: (k) => { try { sessionStorage.removeItem(k); } catch { /* same */ } },
};

const fields = (form) => [...form.elements].filter((el) => el.name && !['password', 'file', 'hidden', 'submit', 'button'].includes(el.type));
const typed = (el) => ['INPUT', 'TEXTAREA'].includes(el.tagName) && !['checkbox', 'radio'].includes(el.type) && el.value !== (el.dataset.initial ?? el.defaultValue); // data-initial: fields whose value React keeps
/** True when a form inside `root` holds something typed but not saved. */
export const hasUnsaved = (root) => [...root.querySelectorAll('form')].some((form) => fields(form).some(typed));

export const saveDraft = (key, form) => session.set(PREFIX + key, JSON.stringify(Object.fromEntries(fields(form).map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]))));
export const clearDraft = (key) => session.remove(PREFIX + key);

/** Puts a kept draft back into the form. Returns true when something was restored. */
export function restoreDraft(key, form) {
  let values;
  try { values = JSON.parse(session.get(PREFIX + key)); } catch { return false; }
  if (!values) return false;
  let restored = false;
  for (const el of fields(form)) {
    if (!(el.name in values)) continue;
    if (el.type === 'checkbox') { restored ||= el.checked !== values[el.name]; el.checked = values[el.name]; continue; }
    if (el.value === values[el.name]) continue;
    el.value = values[el.name];
    el.dispatchEvent(new Event('draft-restored'));
    restored = true;
  }
  return restored;
}

const RETURN = 'tp-return';
/** Called when the login has expired: remembers the page, so logging in again leads back to it. */
export const rememberPage = () => !['/login', '/reset-password'].includes(window.location.pathname) && session.set(RETURN, window.location.pathname + window.location.search);
export function takeRememberedPage() {
  const page = session.get(RETURN);
  session.remove(RETURN);
  return page?.startsWith('/') && !page.startsWith('//') ? page : '/';
}
/** Someone logged out on purpose: the next person at this computer must not find their text. */
export function clearAllDrafts() {
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX) || k === RETURN).forEach((k) => sessionStorage.removeItem(k)); } catch { /* same */ }
}
