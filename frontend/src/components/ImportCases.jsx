import { useMemo, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { api, label } from '../lib/api.js';
import { FIELDS, buildCases, guessColumns, inGroups, splitHeader } from '../lib/importCases.js';
import { Badge, Field, Modal, RequiredMark, useUi } from './ui.jsx';

const EXAMPLE = '\uFEFFTitle,Module,Preconditions,Test Steps,Expected Result,Priority,Test Type\r\n'
  + 'Login with a valid user,Login,The user has an account,"1. Open the login page\n2. Enter the email and password\n3. Press Log in",The dashboard opens,High,Smoke\r\n';
const TYPES = ['FUNCTIONAL', 'POSITIVE', 'NEGATIVE', 'BOUNDARY', 'EDGE', 'REGRESSION', 'SMOKE', 'SANITY', 'UI'];

// The file is read in the browser. The Excel and CSV readers are downloaded only when someone imports.
async function readFile(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('The file is larger than 10 MB. Split it into smaller files.');
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readExcel } = await import('read-excel-file/universal-single-thread');
    return (await readExcel(file)).map((s) => ({ name: s.sheet, data: s.data }));
  }
  if (/\.xls$/i.test(file.name)) throw new Error('This is the old Excel format. Open it in Excel and save it as .xlsx first.');
  const { default: Papa } = await import('papaparse');
  return [{ name: file.name, data: Papa.parse((await file.text()).replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' }).data }];
}

export default function ImportCases({ base, onClose, onDone }) {
  const { toast } = useUi();
  const [file, setFile] = useState(null);
  const [sheet, setSheet] = useState(0);
  const [columns, setColumns] = useState({});
  const [values, setValues] = useState({});
  const [fillExpected, setFillExpected] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const table = useMemo(() => (file ? splitHeader(file.sheets[sheet].data) : null), [file, sheet]);
  const result = useMemo(() => (table ? buildCases(table, columns, { values, fillExpected }) : null), [table, columns, values, fillExpected]);
  const useSheet = (sheets, index) => { setSheet(index); setColumns(guessColumns(splitHeader(sheets[index].data).headers)); setValues({}); setError(''); };

  const choose = async (picked) => {
    if (!picked) return;
    setBusy('Reading the file…'); setError('');
    try {
      const sheets = (await readFile(picked)).filter((s) => splitHeader(s.data).rows.length);
      if (!sheets.length) throw new Error('No rows were found. The first row must hold the column names.');
      setFile({ name: picked.name, sheets });
      // Start on the sheet that looks most like test cases.
      const scores = sheets.map((s) => Object.keys(guessColumns(splitHeader(s.data).headers)).length);
      useSheet(sheets, scores.indexOf(Math.max(...scores)));
    } catch (err) { setError(err.message || 'This file could not be read.'); }
    setBusy('');
  };

  const run = async () => {
    setError('');
    const groups = inGroups(result.cases.map(({ id, ...c }) => c));
    try {
      setBusy('Checking…');
      for (const rows of groups) await api(`${base}/testcases/import`, { method: 'POST', body: { rows, dryRun: true } });
      let done = 0;
      for (const rows of groups) {
        setBusy(`Importing ${done} of ${result.cases.length}…`);
        done += (await api(`${base}/testcases/import`, { method: 'POST', body: { rows } })).imported;
      }
      toast(`Imported ${done} test cases`);
      onDone();
    } catch (err) { setError(err.message); setBusy(''); }
  };

  const missing = FIELDS.filter((f) => f.required && (columns[f.key] === undefined || columns[f.key] === ''));
  const ready = result && !missing.length && !result.problems.length && result.cases.length > 0;

  return (
    <Modal title="Import test cases from Excel or CSV" wide dirty={!!file && !busy} onClose={onClose}>
      <div className="space-y-4 text-sm">
        {!file && <>
          <p>Use the file you already have. In the next step you choose which column holds the title, the steps and so on, so the column names do not matter.</p>
          <label className="tile flex cursor-pointer flex-col items-center gap-2 py-8 text-center" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
            <FileSpreadsheet size={28} className="text-brand" aria-hidden="true" /><b>{busy || 'Choose a file or drop it here'}</b><span className="text-2">.xlsx or .csv, up to 10 MB</span>
            <input type="file" className="sr-only" aria-label="Excel or CSV file" accept=".xlsx,.xls,.csv" onChange={(e) => choose(e.target.files[0])} />
          </label>
          <a className="link" download="test-cases-example.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(EXAMPLE)}`}>Download an example file</a>
        </>}

        {file && <>
          <div className="flex flex-wrap items-center gap-2"><b className="break-all">{file.name}</b>
            {file.sheets.length > 1 && <select className="input !w-auto" aria-label="Sheet" value={sheet} onChange={(e) => useSheet(file.sheets, Number(e.target.value))}>{file.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select>}
            <button className="btn btn-sm" onClick={() => { setFile(null); setError(''); }}>Choose another file</button></div>

          <section aria-label="Match the columns"><h3 className="mb-2 font-semibold">1. Match the columns</h3>
            <div className="grid gap-3 sm:grid-cols-2">{FIELDS.map((f) => (
              <label key={f.key} className="block"><span className="label-text mb-1 block">{f.label}{f.required && <RequiredMark />}</span>
                <select className="input" aria-label={f.label} value={columns[f.key] ?? ''} onChange={(e) => setColumns({ ...columns, [f.key]: e.target.value === '' ? '' : Number(e.target.value) })}>
                  <option value="">Not in this file</option>{table.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </select></label>
            ))}</div>
            {result.skipped.length > 0 && <p className="mt-2 text-2">These columns are not imported: {result.skipped.join(', ')}.</p>}
          </section>

          {(result.unknown.priority.length > 0 || result.unknown.type.length > 0) && (
            <section aria-label="Match the words"><h3 className="mb-2 font-semibold">These words are not known here. Choose what they mean</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {[['priority', ['P2', 'P0', 'P1', 'P3'].map((p) => ({ value: p, label: p }))], ['type', TYPES]].flatMap(([field, options]) => result.unknown[field].slice(0, 30).map((raw) => (
                  <Field key={field + raw} name={field + raw} label={`${field === 'type' ? 'Test type' : 'Priority'} “${raw.slice(0, 40)}”`} options={options} value={values[`${field}:${raw}`] || options[0].value || options[0]} onChange={(e) => setValues({ ...values, [`${field}:${raw}`]: e.target.value })} />
                )))}
              </div></section>
          )}

          <section aria-label="Check the result"><h3 className="mb-2 font-semibold">2. Check the result</h3>
            {missing.length > 0 ? <p className="text-warn">Choose a column for: {missing.map((f) => f.label).join(' and ')}.</p> : (
              <>
                <p className="mb-2"><b>{result.cases.length}</b> test case{result.cases.length === 1 ? '' : 's'} found.{result.cases.length > 3 && ' The first three:'}</p>
                <div className="space-y-2" data-testid="import-preview">{result.cases.slice(0, 3).map((c) => (
                  <div key={c.row} className="tile"><p className="flex flex-wrap items-center gap-2"><b>{c.title || 'No title'}</b><Badge value={c.priority} /><span className="text-2">{[label(c.type), c.module].filter(Boolean).join(' · ')}</span></p>
                    <p className="text-2">{c.steps.length} step{c.steps.length === 1 ? '' : 's'}{c.steps.length > 0 && `: ${c.steps.join(' / ').slice(0, 160)}`}</p>
                    <p className="text-2">Expected: {c.expectedResult.slice(0, 160) || 'missing'}</p></div>
                ))}</div>
                {(result.missingExpected || fillExpected) && <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={fillExpected} onChange={(e) => setFillExpected(e.target.checked)} />Write “To be written” where the expected result is empty</label>}
                {result.problems.length > 0 && <div role="alert" className="callout tone-fail mt-2"><b>{result.problems.length} thing{result.problems.length === 1 ? '' : 's'} to fix in the file:</b><ul className="list-disc pl-5">{result.problems.slice(0, 8).map((p) => <li key={p}>{p}</li>)}</ul>{result.problems.length > 8 && `and ${result.problems.length - 8} more`}</div>}
              </>
            )}
          </section>
          <div className="flex items-center justify-end gap-3">{busy && <span role="status" className="text-2">{busy}</span>}
            <button className="btn-primary" disabled={!ready || !!busy} onClick={run}>Import {result.cases.length} test case{result.cases.length === 1 ? '' : 's'}</button></div>
        </>}
        {error && <p role="alert" className="callout tone-fail text-fail">{error}</p>}
      </div>
    </Modal>
  );
}
