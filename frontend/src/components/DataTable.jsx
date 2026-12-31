import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';

const EMPTY = { columns: [], rows: [] };
const parse = (text) => { try { const t = JSON.parse(text); return Array.isArray(t?.columns) && Array.isArray(t.rows) ? t : EMPTY; } catch { return EMPTY; } };
/** What the form sends: rows without any value are left out. */
export const readTable = (value) => {
  const t = parse(value);
  const columns = t.columns.map((c, i) => c.trim() || `value ${i + 1}`);
  return columns.length ? { columns, rows: t.rows.map((r) => columns.map((_, i) => r[i] || '')).filter((r) => r.some((v) => v.trim())) } : EMPTY;
};
/** "Log in as {{user}}" with the values of one row. */
export const fillRow = (text, table, row) => (row === null || !table?.rows?.[row] ? text : text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (all, name) => { const i = table.columns.findIndex((c) => c.toLowerCase() === name.toLowerCase()); return i < 0 ? all : table.rows[row][i] || '(empty)'; }));

/** Rows of test data: the same steps run once for each row. Cells copied from Excel can be pasted. */
export default function DataTable({ name = 'dataTable', value }) {
  const [first] = useState(() => (value?.columns?.length ? { columns: value.columns, rows: value.rows } : EMPTY));
  const [t, setT] = useState(first);
  const field = useRef(null);
  useEffect(() => {
    const el = field.current;
    const onRestore = () => setT(parse(el.value));
    el.addEventListener('draft-restored', onRestore);
    return () => el.removeEventListener('draft-restored', onRestore);
  }, []);
  const cell = (r, c, v) => setT({ ...t, rows: t.rows.map((row, i) => (i === r ? t.columns.map((_, k) => (k === c ? v : row[k] || '')) : row)) });
  const addColumn = () => setT({ columns: [...t.columns, ''], rows: (t.rows.length ? t.rows : [[]]).map((r) => [...r, '']) });
  const removeColumn = (c) => { const columns = t.columns.filter((_, i) => i !== c); setT(columns.length ? { columns, rows: t.rows.map((r) => r.filter((_, i) => i !== c)) } : EMPTY); };
  // From Excel: the first line becomes the column names when pasted into a column name.
  const paste = (r, c) => (e) => {
    const lines = e.clipboardData.getData('text').replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    if (lines.length < 2 && lines[0].length < 2) return;
    e.preventDefault();
    const columns = [...t.columns]; const rows = t.rows.map((x) => [...x]);
    lines.forEach((line, i) => line.forEach((v, k) => {
      const at = r + i; const col = c + k;
      if (col > 19 || at > 199) return;
      while (columns.length <= col) columns.push('');
      if (at < 0) { columns[col] = v.trim().slice(0, 60); return; }
      while (rows.length <= at) rows.push([]);
      rows[at][col] = v.slice(0, 1000);
    }));
    setT({ columns, rows: rows.map((x) => columns.map((_, i) => x[i] || '')) });
  };
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="label-text mb-1 text-sm">Data rows (optional)</legend>
      <textarea ref={field} name={name} className="hidden" tabIndex={-1} aria-hidden="true" readOnly value={JSON.stringify(t)} data-initial={JSON.stringify(first)} />
      {t.columns.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3"><button type="button" className="btn btn-sm" onClick={addColumn}><Plus size={14} />Add data rows</button><span className="text-xs text-2">Runs the same steps once for every row, for example for each kind of user.</span></div>
      ) : <>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr>{t.columns.map((c, i) => <th key={i} className="min-w-32 p-1 text-left font-normal"><span className="flex"><input className="input font-semibold" aria-label={`Name of column ${i + 1}`} placeholder={`Column ${i + 1}, e.g. user`} maxLength={60} value={c} onPaste={paste(-1, i)} onChange={(e) => setT({ ...t, columns: t.columns.map((x, n) => (n === i ? e.target.value : x)) })} /><button type="button" className="btn-ghost btn-sm !px-1" aria-label={`Remove column ${i + 1}`} onClick={() => removeColumn(i)}><X size={14} /></button></span></th>)}
            <th className="w-8 p-1"><button type="button" className="btn btn-sm !px-1.5" disabled={t.columns.length >= 20} aria-label="Add column" title="Add column" onClick={addColumn}><Plus size={14} /></button></th></tr></thead>
          <tbody>{t.rows.map((row, r) => (
            <tr key={r}>{t.columns.map((_, c) => <td key={c} className="p-1"><input className="input" aria-label={`Row ${r + 1}, column ${c + 1}`} maxLength={1000} value={row[c] || ''} onPaste={paste(r, c)} onChange={(e) => cell(r, c, e.target.value)} /></td>)}
              <td className="p-1"><button type="button" className="btn-ghost btn-sm !px-1.5" aria-label={`Remove row ${r + 1}`} onClick={() => setT({ ...t, rows: t.rows.filter((_, i) => i !== r) })}><X size={15} /></button></td></tr>
          ))}</tbody>
        </table></div>
        <div className="mt-2 flex flex-wrap items-center gap-3"><button type="button" className="btn btn-sm" disabled={t.rows.length >= 200} onClick={() => setT({ ...t, rows: [...t.rows, t.columns.map(() => '')] })}><Plus size={14} />Add row</button>
          <span className="text-xs text-2">Write {`{{${t.columns.find((c) => c.trim()) || 'user'}}}`} in a step to use the value. You can paste cells from Excel.</span></div>
      </>}
    </fieldset>
  );
}
