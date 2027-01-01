import { useState } from 'react';
import { useApp } from '../App.jsx';
import EnvironmentField from './EnvironmentField.jsx';
import { api, dateTime } from '../lib/api.js';
import { Badge, Field, Modal, formData, useLoad, useUi } from './ui.jsx';

const post = async (path, xml) => {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/xml', 'X-Requested-With': 'testpilot' }, body: xml });
  const body = await res.json().catch(() => ({ message: `The server answered with status ${res.status}` }));
  if (!res.ok) throw new Error(body.message);
  return body.data;
};

/** Brings the results of automated tests in: from a JUnit report, or straight from a CI job. */
export default function ImportResults({ releases, onClose, onDone }) {
  const [tab, setTab] = useState('file');
  return (
    <Modal title="Import automated results" onClose={onClose} wide>
      <div className="seg-group mb-4" role="tablist">{[['file', 'From a report file'], ['ci', 'From CI, automatically']].map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'seg-on' : 'seg'} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === 'file' ? <FromFile releases={releases} onDone={onDone} /> : <FromCi releases={releases} />}
    </Modal>
  );
}

function FromFile({ releases, onDone }) {
  const { project } = useApp();
  const { toast } = useUi();
  const base = `/projects/${project.id}`;
  const [file, setFile] = useState(null); // { name, xml, tests }
  const [links, setLinks] = useState({}); // automated test → test case chosen here
  const [create, setCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const read = async (f) => {
    if (!f) return;
    setBusy(true);
    try { const xml = await f.text(); setFile({ name: f.name, xml, tests: await post(`${base}/imports/junit?preview=1`, xml) }); setLinks({}); } catch (err) { setFile(null); toast(err.message, 'error'); }
    setBusy(false);
  };
  const open = file ? [...new Map(file.tests.filter((t) => !t.testCase).map((t) => [t.key, t])).values()] : [];
  const matched = file ? new Set(file.tests.filter((t) => t.testCase).map((t) => t.testCase.id)).size : 0;
  const n = (count, one, many) => <><b>{count}</b> {count === 1 ? one : many}</>;
  const chosen = Object.entries(links).filter(([, id]) => id);
  const save = async (e) => {
    const { name, build, environment, release } = formData(e);
    setBusy(true);
    try {
      if (chosen.length) await api(`${base}/imports/links`, { method: 'PUT', body: { links: chosen.map(([key, c]) => ({ name: key, testCaseId: c.id })) } });
      const query = new URLSearchParams(Object.entries({ name, build, environment, release, create: create ? '1' : '' }).filter(([, v]) => v));
      const done = await post(`${base}/imports/junit?${query}`, file.xml);
      toast(`${done.passed} passed, ${done.failed} failed, ${done.skipped} skipped`);
      onDone(done.run);
    } catch (err) { toast(err.message, 'error'); setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-4 text-sm">
      <p className="text-2">Playwright, Cypress, Selenium (JUnit, TestNG), pytest and most other tools can write a JUnit XML report. A test belongs to a test case when its name contains the ID, for example <code>{project.key}-TC-001 login works</code>.</p>
      <label className="block"><span className="label-text mb-1 block">JUnit report (.xml) <span className="text-fail">*</span></span><input type="file" accept=".xml,application/xml,text/xml" required disabled={busy} onChange={(e) => read(e.target.files[0])} /></label>
      {file && <>
        <p role="status">{n(file.tests.length, 'test', 'tests')} in this report, for {n(matched + new Set(chosen.map(([, c]) => c.id)).size, 'test case', 'test cases')}.{open.length > chosen.length && <> {n(open.length - chosen.length, 'test has', 'tests have')} no test case yet.</>}</p>
        {open.length > 0 && <fieldset className="tile space-y-2"><legend className="sr-only">Tests without a test case</legend>
          <label className="flex items-center gap-2"><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />Add a new test case for every test that has none</label>
          <p className="text-xs text-2">Or choose the test case yourself. We remember your choice for the next report.</p>
          <ul className="max-h-64 space-y-2 overflow-y-auto">{open.slice(0, 100).map((t) => (
            <li key={t.key} className="grid items-center gap-2 sm:grid-cols-[1fr_16rem]"><span className="min-w-0 break-words"><Badge value={t.status} /> {t.name}<span className="block text-xs text-2">{t.group}</span></span><CasePicker value={links[t.key]} label={`Test case for ${t.name}`} onChange={(c) => setLinks({ ...links, [t.key]: c })} /></li>
          ))}</ul>
          {open.length > 100 && <p className="text-xs text-2">Showing the first 100 of {open.length}.</p>}
        </fieldset>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="name" label="Name of the test run" maxLength={150} placeholder="Automated tests" />
          <Field name="release" label="Release" options={[{ value: '', label: 'No release' }, ...releases.map((r) => ({ value: r.id, label: r.name }))]} />
          <Field name="build" label="Build or version" maxLength={100} />
          <EnvironmentField defaultValue={project.environment} />
        </div>
        <div className="text-right"><button className="btn-primary" disabled={busy || (!matched && !chosen.length && !create)}>{busy ? 'Saving…' : 'Save results'}</button></div>
      </>}
    </form>
  );
}

/** Finds a test case by its ID or words. */
export function CasePicker({ value, onChange, label: name = 'Test case', placeholder = 'Find a test case' }) {
  const { project } = useApp();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const found = useLoad(`/projects/${project.id}/testcases?${new URLSearchParams({ pageSize: 8, ...(q.trim() && { search: q.trim() }) })}`);
  if (value) return <span className="flex items-center gap-1"><span className="min-w-0 flex-1 truncate" title={value.title}><b>{value.code}</b> {value.title}</span><button type="button" className="btn-ghost btn-sm" aria-label={`Remove ${name}`} onClick={() => onChange(null)}>✕</button></span>;
  return (
    <span className="relative block" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input className="input" aria-label={name} placeholder={placeholder} value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      {open && <ul className="popover absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto">
        {found.data?.items.length === 0 && <li className="px-2 py-1.5 text-2">No test cases match.</li>}
        {found.data?.items.map((t) => <li key={t.id}><button type="button" className="w-full rounded px-2 py-1.5 text-left hover:bg-[var(--nav-hover)]" onClick={() => { onChange({ id: t.id, code: t.code, title: t.title }); setQ(''); setOpen(false); }}><b>{t.code}</b> {t.title}</button></li>)}
      </ul>}
    </span>
  );
}

function FromCi({ releases }) {
  const { project, owner } = useApp();
  const { toast, confirm } = useUi();
  const base = `/projects/${project.id}/imports/tokens`;
  const tokens = useLoad(base);
  const [made, setMade] = useState(null);
  const url = `${window.location.origin}/api/ci/junit`;
  const release = releases.find((r) => r.status === 'TESTING')?.name;
  const query = `build=$GITHUB_RUN_NUMBER${release ? `&release=${encodeURIComponent(release)}` : ''}`;
  const add = async (e) => {
    const body = formData(e); const form = e.currentTarget;
    try { setMade(await api(base, { method: 'POST', body })); form.reset(); tokens.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async (t) => {
    if (!(await confirm(`Delete the token “${t.name}”? Jobs that use it can no longer send results.`))) return;
    try { await api(`${base}/${t.id}`, { method: 'DELETE' }); setMade(null); tokens.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const step = `- name: Send results to QASaathi
  if: always()
  run: >
    curl --fail-with-body -sS "${url}?${query}"
    -H "Authorization: Bearer \${{ secrets.QASAATHI_TOKEN }}"
    -H "Content-Type: application/xml"
    --data-binary @results.xml`;
  return (
    <div className="space-y-4 text-sm">
      <p className="text-2">Your CI job sends its JUnit report after every run. Each report becomes a finished test run here, and counts for the release you name.</p>
      <h3 className="font-semibold">1. Create a token</h3>
      {!owner ? <p className="text-2">Ask a project lead to create a token.</p> : <>
        <form onSubmit={add} className="flex gap-2"><input className="input" name="name" aria-label="Token name" placeholder="Token name, for example GitHub Actions *" required minLength={2} maxLength={60} /><button className="btn">Create token</button></form>
        {made && <div className="callout space-y-1" role="status"><p>Copy this token now. It is not shown again.</p><input className="input font-mono !text-xs" readOnly aria-label="New token" value={made.token} onFocus={(e) => e.target.select()} /></div>}
        <ul className="space-y-1">{tokens.data?.map((t) => <li key={t.id} className="flex items-center gap-2"><b>{t.name}</b><span className="mr-auto text-xs text-2">{t.lastUsedAt ? `last used ${dateTime(t.lastUsedAt)}` : 'never used'}</span><button className="btn-danger btn-sm" onClick={() => remove(t)}>Delete</button></li>)}</ul>
      </>}
      <h3 className="font-semibold">2. Save it in GitHub</h3>
      <p>In your repository open Settings, Secrets and variables, Actions. Add a secret with the name <code>QASAATHI_TOKEN</code>.</p>
      <h3 className="font-semibold">3. Add this step after your tests</h3>
      <pre className="code-block" data-testid="ci-step">{step}</pre>
      <p className="text-xs text-2">Playwright writes the report with <code>PLAYWRIGHT_JUNIT_OUTPUT_NAME=results.xml npx playwright test --reporter=junit</code>. Other CI systems use the same command with their own build number. Add <code>&amp;create=true</code> to the address to add test cases for new tests, or <code>&amp;run={project.key}-RUN-001</code> to put the results into an open test run.{window.location.hostname === 'localhost' && ' This address is on your own computer, so only jobs on this computer can reach it. Use the address of the live website for GitHub Actions.'}</p>
    </div>
  );
}
