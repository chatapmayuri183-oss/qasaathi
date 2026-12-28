import { useState } from 'react';
import { Copy, FileJson, FileSpreadsheet, Plus, Trash2, Wand2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { api } from '../lib/api.js';
import { copyToClipboard, download, rowsToCsv, rowsToSheet, slug, tablesToXlsx } from '../lib/exporters.js';
import { Async, useLoad, useUi, ModuleTitle } from '../components/ui.jsx';

const PRESETS = {
  'Signup users': [['Full name', 'fullName'], ['email', 'email'], ['phone', 'phone'], ['password', 'password'], ['dob', 'dob'], ['city', 'city']],
  'Login credentials': [['email', 'email', 'mixed'], ['password', 'password', 'mixed']],
  Addresses: [['street', 'street'], ['city', 'city'], ['state', 'state'], ['postalCode', 'postalCode'], ['country', 'country']],
  'Payment (test cards)': [['cardholder', 'fullName'], ['brand', 'cardBrand'], ['cardNumber', 'cardNumber'], ['expiry', 'cardExpiry'], ['cvv', 'cvv']],
  'Orders API payload': [['orderId', 'uuid'], ['customerEmail', 'email'], ['quantity', 'integer', 'valid', { min: 1, max: 10 }], ['amount', 'decimal', 'valid', { min: 1, max: 5000 }], ['status', 'oneOf', 'valid', { values: 'PLACED, PAID, SHIPPED, DELIVERED' }], ['orderDate', 'date']],
};
const toFields = (rows) => rows.map(([name, type, variant = 'valid', options = {}]) => ({ name, type, variant, options }));
const OPTION_LABELS = { min: 'Min', max: 'Max', from: 'From (YYYY-MM-DD)', to: 'To (YYYY-MM-DD)', values: 'Values (comma separated)', start: 'Start at' };

export default function TestData() {
  const { project, projects, readOnly } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}/test-data`;
  const [saveTo, setSaveTo] = useState(project.id);
  const meta = useLoad(`${base}/types`);
  const saved = useLoad(base);
  const [fields, setFields] = useState(toFields(PRESETS['Signup users']));
  const [count, setCount] = useState(25);
  const [locale, setLocale] = useState('en_IN');
  const [seed, setSeed] = useState('');
  const [result, setResult] = useState(null); // { rows, seed, name? }
  const [busy, setBusy] = useState(false);
  const typeOf = (id) => meta.data?.types.find((t) => t.id === id);
  const setField = (i, patch) => setFields((list) => list.map((f, n) => (n === i ? { ...f, ...patch } : f)));

  const generate = async () => {
    setBusy(true);
    try {
      const data = await api(`${base}/generate`, { method: 'POST', body: { fields, count: Number(count), locale, ...(seed !== '' && { seed: Number(seed) }) } });
      setResult(data);
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('name');
    try {
      const form = e.currentTarget;
      await api(`/projects/${saveTo}/test-data`, { method: 'POST', body: { name, fields, count: Number(count), locale, seed: result.seed } });
      const key = projects.data?.find((p) => p.id === saveTo)?.key || project.key;
      toast(saveTo === project.id ? 'Data set saved' : `Data set saved in ${key}. Switch to ${key} at the top to see it.`);
      form?.reset?.(); saved.reload();
    } catch (err) { toast(err.message, 'error'); }
  };
  const load = async (set) => {
    try {
      const full = await api(`${base}/${set.id}`);
      setFields(full.fields); setCount(full.count); setLocale(full.locale); setSeed(String(full.seed));
      setResult({ rows: full.rows, seed: full.seed, name: full.name });
    } catch (err) { toast(err.message, 'error'); }
  };
  const exportRows = async (rows, name, kind) => {
    try {
      if (kind === 'csv') download(new Blob([rowsToCsv(rows)], { type: 'text/csv' }), `${slug(name)}.csv`);
      if (kind === 'json') download(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }), `${slug(name)}.json`);
      if (kind === 'xlsx') download(await tablesToXlsx([rowsToSheet('Test data', rows)]), `${slug(name)}.xlsx`);
      if (kind === 'copy') { await copyToClipboard({ text: JSON.stringify(rows, null, 2) }); toast('JSON copied'); }
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="space-y-4">
      <ModuleTitle>Test Data Generator</ModuleTitle>
      <p className="text-sm text-slate-500">Fictional data only: emails use reserved example domains and card numbers are public test numbers. The same seed always gives the same data, so a failing test can be reproduced.</p>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">Presets:</span>
          {Object.keys(PRESETS).map((p) => <button key={p} className="btn" onClick={() => { setFields(toFields(PRESETS[p])); setResult(null); }}>{p}</button>)}
        </div>
        <Async state={meta}>{({ types, locales }) => (
          <>
            <div className="overflow-x-auto"><table className="w-full">
              <thead><tr>{['Column name', 'Type', 'Data', 'Options', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{fields.map((f, i) => {
                const t = typeOf(f.type);
                return (
                  <tr key={i}>
                    <td className="td"><input className="input" aria-label={`Column ${i + 1} name`} value={f.name} onChange={(e) => setField(i, { name: e.target.value })} /></td>
                    <td className="td"><select className="input" aria-label={`Column ${i + 1} type`} value={f.type} onChange={(e) => setField(i, { type: e.target.value, options: {}, variant: typeOf(e.target.value)?.canBeInvalid ? f.variant : 'valid' })}>
                      {types.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></td>
                    <td className="td"><select className="input" aria-label={`Column ${i + 1} data`} value={f.variant} disabled={!t?.canBeInvalid} onChange={(e) => setField(i, { variant: e.target.value })}
                      title={t?.canBeInvalid ? '' : 'This type has no invalid values'}>
                      <option value="valid">Valid</option><option value="invalid">Invalid</option><option value="mixed">Mixed (~30% invalid)</option></select></td>
                    <td className="td"><div className="flex flex-wrap gap-1">{(t?.options || []).map((o) => (
                      <input key={o} className="input !w-36" placeholder={OPTION_LABELS[o]} aria-label={`Column ${i + 1} ${OPTION_LABELS[o]}`} value={f.options?.[o] ?? ''}
                        onChange={(e) => setField(i, { options: { ...f.options, [o]: e.target.value } })} />
                    ))}</div></td>
                    <td className="td"><button className="btn" aria-label={`Remove column ${i + 1}`} onClick={() => setFields(fields.filter((_, n) => n !== i))} disabled={fields.length === 1}><Trash2 size={14} /></button></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
            <div className="flex flex-wrap items-end gap-3">
              <button className="btn" onClick={() => setFields([...fields, { name: `column${fields.length + 1}`, type: 'sentence', variant: 'valid', options: {} }])} disabled={fields.length >= 30}><Plus size={14} />Add column</button>
              <label className="flex flex-col gap-1 text-sm">Rows<input className="input !w-24" type="number" min={1} max={1000} value={count} onChange={(e) => setCount(e.target.value)} aria-label="Number of rows" /></label>
              <label className="flex flex-col gap-1 text-sm">Locale<select className="input !w-36" value={locale} onChange={(e) => setLocale(e.target.value)} aria-label="Locale">
                {locales.map((l) => <option key={l} value={l}>{{ en_IN: 'India', en_US: 'United States', en_GB: 'United Kingdom' }[l]}</option>)}</select></label>
              <label className="flex flex-col gap-1 text-sm">Seed (optional)<input className="input !w-36" type="number" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="random" aria-label="Seed" /></label>
              <button className="btn-primary" onClick={generate} disabled={busy || readOnly}><Wand2 size={16} />{busy ? 'Generating…' : 'Generate'}</button>
            </div>
          </>
        )}</Async>
      </section>

      {result && (
        <section className="card space-y-3" data-testid="data-preview">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-semibold">{result.name || 'Generated data'} — {result.rows.length} rows <span className="text-sm font-normal text-slate-500">(seed {result.seed})</span></h2>
            <button className="btn" onClick={() => exportRows(result.rows, result.name || `${project.key}-test-data`, 'csv')}><FileSpreadsheet size={14} />CSV</button>
            <button className="btn" onClick={() => exportRows(result.rows, result.name || `${project.key}-test-data`, 'xlsx')}><FileSpreadsheet size={14} />Excel</button>
            <button className="btn" onClick={() => exportRows(result.rows, result.name || `${project.key}-test-data`, 'json')}><FileJson size={14} />JSON</button>
            <button className="btn" onClick={() => exportRows(result.rows, '', 'copy')}><Copy size={14} />Copy JSON</button>
          </div>
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full">
              <thead className="sticky top-0 bg-white dark:bg-slate-900"><tr>{Object.keys(result.rows[0] || {}).map((c) => <th key={c} className="th">{c}</th>)}</tr></thead>
              <tbody>{result.rows.slice(0, 100).map((r, i) => (
                <tr key={i} className={r.expected === 'invalid' ? 'bg-red-50 dark:bg-red-950/40' : ''}>{Object.values(r).map((v, j) => <td key={j} className="td max-w-xs truncate font-mono text-xs" title={String(v)}>{String(v)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
          {result.rows.length > 100 && <p className="text-xs text-slate-500">Showing the first 100 rows. Exports include all {result.rows.length}.</p>}
          {!readOnly && !result.name && (
            <form onSubmit={save} className="flex flex-wrap items-center gap-2"><input className="input !w-72 max-w-full" name="name" placeholder="Name this data set *" aria-label="Data set name" required minLength={2} />
              <select className="input !w-auto max-w-full" aria-label="Save to project" value={saveTo} onChange={(e) => setSaveTo(e.target.value)}>
                {(projects.data || [project]).filter((p) => p.id === project.id || p.status !== 'ARCHIVED').map((p) => <option key={p.id} value={p.id}>Save to {p.key} — {p.name}</option>)}
              </select>
              <button className="btn-primary">Save data set</button></form>
          )}
        </section>
      )}

      <Boundaries base={base} readOnly={readOnly} onExport={exportRows} />

      <section className="card space-y-2">
        <h2 className="font-semibold">Saved data sets</h2>
        <Async state={saved} isEmpty={(d) => !d.length} empty="No saved data sets yet.">{(sets) => (
          <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">{sets.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="mr-auto"><b>{s.name}</b> · {s.count} rows · {s.fields.length} columns · seed {s.seed} · {s.createdBy.name}, {new Date(s.createdAt).toLocaleDateString()}</span>
              <button className="btn" onClick={() => load(s)}>Open</button>
              {!readOnly && <button className="btn-danger" onClick={async () => { if (await confirm(`Delete "${s.name}"?`)) { try { await api(`${base}/${s.id}`, { method: 'DELETE' }); saved.reload(); } catch (err) { toast(err.message, 'error'); } } }}>Delete</button>}
            </li>
          ))}</ul>
        )}</Async>
      </section>
    </div>
  );
}

function Boundaries({ base, readOnly, onExport }) {
  const { toast } = useUi();
  const [form, setForm] = useState({ kind: 'number', min: 18, max: 60, step: 1 });
  const [rows, setRows] = useState(null);
  const run = async (e) => {
    e.preventDefault();
    try { setRows(await api(`${base}/boundaries`, { method: 'POST', body: { kind: form.kind, min: Number(form.min), max: Number(form.max), step: Number(form.step) } })); }
    catch (err) { toast(err.message, 'error'); }
  };
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Boundary value analysis</h2>
      <p className="text-sm text-slate-500">Enter an allowed range to get the values worth testing: just outside, on and just inside each boundary, plus a middle value.</p>
      <form onSubmit={run} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">Range of<select className="input !w-44" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="Boundary kind">
          <option value="number">a number</option><option value="length">text length</option></select></label>
        <label className="flex flex-col gap-1 text-sm">Minimum<input className="input !w-28" type="number" step="any" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} aria-label="Minimum" /></label>
        <label className="flex flex-col gap-1 text-sm">Maximum<input className="input !w-28" type="number" step="any" value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} aria-label="Maximum" /></label>
        {form.kind === 'number' && <label className="flex flex-col gap-1 text-sm">Step<input className="input !w-24" type="number" step="any" value={form.step} onChange={(e) => setForm({ ...form, step: e.target.value })} aria-label="Step" /></label>}
        <button className="btn-primary" disabled={readOnly}>Calculate</button>
      </form>
      {rows && (
        <>
          <table className="w-full" data-testid="boundaries"><thead><tr>{['Case', form.kind === 'length' ? 'Length' : 'Value', 'Expected'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.label}><td className="td">{r.label}</td><td className="td font-mono text-xs">{form.kind === 'length' ? r.length : String(r.value)}</td>
              <td className={`td ${r.expected === 'invalid' ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>{r.expected === 'invalid' ? 'Reject' : 'Accept'}</td></tr>)}</tbody></table>
          <button className="btn" onClick={() => onExport(rows, `boundaries-${form.kind}-${form.min}-${form.max}`, 'csv')}><FileSpreadsheet size={14} />CSV</button>
        </>
      )}
    </section>
  );
}
