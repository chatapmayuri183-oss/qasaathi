import { useState } from 'react';
import { api, label } from '../lib/api.js';
import { Field, formData, useLoad, useUi } from './ui.jsx';

const TYPES = [{ value: 'TEXT', label: 'Text' }, { value: 'NUMBER', label: 'Number' }, { value: 'SELECT', label: 'List of choices' }, { value: 'CHECKBOX', label: 'Yes or no' }, { value: 'DATE', label: 'Date' }];
const PREFIX = 'custom.';
const lines = (text) => [...new Set(text.split('\n').map((s) => s.trim()).filter(Boolean))];

/** The fields the team added, inside the form of a test case or a bug. */
export const CustomInputs = ({ fields = [], values = {} }) => fields.map((f) => {
  const name = PREFIX + f.id;
  if (f.type === 'CHECKBOX') return <label key={f.id} className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name={name} value="true" defaultChecked={!!values[f.id]} />{f.name}</label>;
  const props = { key: f.id, name, label: f.name, required: f.required, defaultValue: values[f.id] ?? '' };
  if (f.type === 'SELECT') return <Field {...props} key={f.id} options={[{ value: '', label: 'Choose' }, ...f.options.map((o) => ({ value: o, label: o }))]} />;
  return <Field {...props} key={f.id} type={f.type.toLowerCase()} {...(f.type === 'NUMBER' && { step: 'any' })} {...(f.type === 'TEXT' && { maxLength: 1000 })} />;
});

/** Moves the "custom.<id>" boxes of a form into one object. */
export function readCustom(body, fields = []) {
  const rest = Object.fromEntries(Object.entries(body).filter(([k]) => !k.startsWith(PREFIX)));
  return fields.length ? { ...rest, custom: Object.fromEntries(fields.map((f) => [f.id, body[PREFIX + f.id] ?? ''])) } : rest;
}

/** The filled-in values, for reading. */
export const CustomValues = ({ fields = [], values = {} }) => {
  const filled = fields.filter((f) => values[f.id] !== undefined && values[f.id] !== '' && values[f.id] !== false);
  return filled.length > 0 && <p className="flex flex-wrap gap-x-4 gap-y-1" data-testid="custom-values">{filled.map((f) => <span key={f.id}><b>{f.name}:</b> {f.type === 'CHECKBOX' ? 'Yes' : f.type === 'DATE' ? new Date(`${values[f.id]}T00:00`).toLocaleDateString() : values[f.id]}</span>)}</p>;
};

/** Filters for the fields with fixed choices. The value is "<field id>:<choice>". */
export const customFilters = (fields = []) => fields.filter((f) => ['SELECT', 'CHECKBOX'].includes(f.type)).flatMap((f) => (f.type === 'CHECKBOX' ? [{ value: `${f.id}:true`, label: `${f.name}: yes` }] : f.options.map((o) => ({ value: `${f.id}:${o}`, label: `${f.name}: ${o}` }))));

export const useCustomFields = (projectId, entity) => (useLoad(`/projects/${projectId}/fields`).data || []).filter((f) => f.entity === entity);

/** Project settings: add, change and remove fields. */
export default function CustomFields({ projectId }) {
  const path = `/projects/${projectId}/fields`;
  const state = useLoad(path);
  const { toast, confirm } = useUi();
  const [form, setForm] = useState(null); // {} for a new field
  const [type, setType] = useState('TEXT');
  const act = async (url, options, message) => {
    try { await api(url, options); await state.reload(); toast(message); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  const save = async (e) => {
    const { options = '', required, ...body } = formData(e);
    const data = { ...body, required: !!required, options: lines(options) };
    if (await act(form.id ? `${path}/${form.id}` : path, { method: form.id ? 'PATCH' : 'POST', body: data }, 'Field saved')) setForm(null);
  };
  const remove = async (f) => (await confirm(`Remove the field “${f.name}”? What people filled in is no longer shown.`, 'Remove')) && act(`${path}/${f.id}`, { method: 'DELETE' }, 'Field removed');
  const open = (f) => { setType(f.type || 'TEXT'); setForm(f); };
  return (
    <section className="space-y-3 text-sm" aria-label="Your own fields">
      <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-semibold">Your own fields</h3>{!form && <button className="btn btn-sm" onClick={() => open({})}>Add field</button>}</div>
      {state.data?.length === 0 && !form && <p className="text-2">Add fields that QASaathi does not have, for example Browser or Customer, to test cases and bugs.</p>}
      {state.data?.length > 0 && <ul className="space-y-1.5">{state.data.map((f) => (
        <li key={f.id} className="flex flex-wrap items-center gap-2"><span className="mr-auto"><b>{f.name}</b><span className="text-2"> · {f.entity === 'CASE' ? 'test cases' : 'bugs'} · {TYPES.find((t) => t.value === f.type)?.label || label(f.type)}{f.required && ' · required'}</span></span>
          <button className="btn btn-sm" onClick={() => open(f)} aria-label={`Change ${f.name}`}>Change</button><button className="btn-danger btn-sm" onClick={() => remove(f)} aria-label={`Remove ${f.name}`}>Remove</button></li>
      ))}</ul>}
      {form && <form key={form.id || 'new'} onSubmit={save} className="tile grid gap-3 sm:grid-cols-2">
        <Field name="name" label="Field name" required minLength={2} maxLength={60} defaultValue={form.name} />
        {!form.id && <Field name="entity" label="Belongs to" options={[{ value: 'CASE', label: 'Test cases' }, { value: 'BUG', label: 'Bugs' }]} />}
        {!form.id && <Field name="type" label="Kind of value" options={TYPES} value={type} onChange={(e) => setType(e.target.value)} />}
        {type === 'SELECT' && <div className="sm:col-span-2"><Field name="options" label="Choices, one per line" as="textarea" required defaultValue={form.options?.join('\n')} /></div>}
        {type !== 'CHECKBOX' && <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" name="required" value="1" defaultChecked={form.required} />Must be filled in</label>}
        <div className="flex gap-2 sm:col-span-2"><button className="btn-primary">Save field</button><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button></div>
      </form>}
    </section>
  );
}
