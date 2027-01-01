// Live reference for the QASaathi design system. Everything here is the real component or token used by the app,
// so this page can never drift away from the product. Rules and reasons: docs/DESIGN_SYSTEM.md.
import { useState } from 'react';
import { Bug, CircleCheck, CircleX, Download, Palette, Play, Plus, TriangleAlert } from 'lucide-react';
import { ThemeSwitcher } from '../App.jsx';
import { Badge, CardTitle, EmptyState, Field, IconChip, Modal, PageHeader, useUi } from '../components/ui.jsx';
import { Logo, LogoMark } from '../components/Logo.jsx';
import { BannerArt } from '../components/BannerArt.jsx';
import { NAV_ITEMS } from '../lib/nav.js';

const SURFACES = [['--bg', 'Canvas'], ['--sidebar', 'Sidebar'], ['--card', 'Card'], ['--surface-2', 'Inner surface'], ['--border', 'Border'], ['--brand-soft', 'Brand soft'], ['--brand-btn', 'Brand button'], ['--brand', 'Brand text'], ['--heading', 'Heading'], ['--text', 'Body text'], ['--text-2', 'Secondary text'], ['--muted', 'Muted text']];
const STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_RUN', 'IN_PROGRESS'];
const SERIES = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5'];

const Swatch = ({ token, name }) => (
  <div className="tile !p-2">
    <div className="h-14 rounded-lg border border-theme" style={{ background: `var(${token})` }} />
    <p className="mt-2 px-1 text-sm font-medium">{name}</p><p className="px-1 font-mono text-xs text-2">{token}</p>
  </div>
);
const Section = ({ title, note, children }) => (
  <section className="card space-y-4"><div><h2 className="text-base font-semibold">{title}</h2>{note && <p className="mt-0.5 max-w-3xl text-sm text-2">{note}</p>}</div>{children}</section>
);

export default function DesignSystem() {
  const { toast, confirm } = useUi();
  const [tab, setTab] = useState('list');
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader icon={Palette} title="Design system" subtitle="Colours, type and components used across QASaathi, shown live."><ThemeSwitcher full /></PageHeader>

      <Section title="Logo" note="The Lifecycle Ring: three white dots for Plan, Test and Track, a green dot for Release, and a tick for checked. Under 48 px the app uses a bolder drawing, so it stays clear.">
        <div className="flex flex-wrap items-center gap-6"><LogoMark size={96} /><LogoMark size={64} /><LogoMark size={32} /><LogoMark size={16} /><Logo large /></div>
      </Section>

      <Section title="Colour" note="Pages use these names, never raw colour codes. Switch the theme above: every name has a light and a dark value.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{SURFACES.map(([t, n]) => <Swatch key={t} token={t} name={n} />)}</div>
      </Section>

      <Section title="Status" note="Light green for pass, light red for fail. The colour always comes with a word, so nobody has to rely on colour alone.">
        <div className="flex flex-wrap gap-2">{STATUSES.map((s) => <Badge key={s} value={s} />)}{['P0', 'P1', 'P2'].map((s) => <Badge key={s} value={s} />)}</div>
        <p className="text-sm text-2">Priorities are navy and grey. Red is only for something that went wrong: a failed test, a critical bug, an error, or the last step of deleting.</p>
        <div className="grid gap-3 md:grid-cols-3">
          <p className="callout tone-pass">Your password was changed.</p>
          <p className="callout tone-warn">Email is not set up on this server.</p>
          <p className="callout tone-fail">The API did not answer. Try again.</p>
        </div>
      </Section>

      <Section title="Modules" note="Each module owns one hue. It colours the open page's icon in the sidebar and the soft glow behind the page title.">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {NAV_ITEMS.map(({ to, label, icon, color }) => <div key={to} className="tile flex items-center gap-3"><IconChip icon={icon} color={color} /><span className="font-medium">{label}</span></div>)}
        </div>
      </Section>

      <Section title="Type" note="Three sizes for reading: 12 for details, 14 for everything normal, 16 for section titles. Page titles are 24. Sora for titles and key figures, Geist for everything people read or fill in, Geist Mono for IDs and code.">
        <div className="space-y-3">
          <p className="page-title">Page title, Sora 24</p>
          <p className="font-display text-base font-semibold text-[color:var(--heading)]">Section title, Sora 16</p>
          <p className="kpi">98.4%</p>
          <p>Body text, Geist 14. The login form accepts a password of exactly eight characters.</p>
          <p className="label-text">Field label, Geist 14</p>
          <p className="font-mono text-xs">DEMO-TC-001, Geist Mono 12</p>
        </div>
      </Section>

      <Section title="Buttons" note="One primary button per page or dialog. Table rows use the soft button for their main action.">
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary"><Plus size={16} />Primary</button><button className="btn"><Download size={16} />Secondary</button>
          <button className="btn-soft"><Play size={16} />Soft</button><button className="btn-ghost">Ghost</button><button className="btn-danger">Danger</button><button className="btn-primary" disabled>Disabled</button>
          <button className="btn btn-sm">Small</button>
        </div>
        <div className="seg-group" role="tablist" aria-label="Example tabs">
          {[['list', 'List'], ['matrix', 'Traceability matrix']].map(([id, t]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'seg-on' : 'seg'} onClick={() => setTab(id)}>{t}</button>)}
        </div>
      </Section>

      <Section title="Forms" note="Mandatory fields have a red star. Password fields have a show and hide button.">
        <div className="grid gap-3 md:grid-cols-3">
          <Field name="ds-title" label="Title" required placeholder="Login with valid details" />
          <Field name="ds-priority" label="Priority" options={['HIGH', 'MEDIUM', 'LOW']} />
          <Field name="ds-secret" label="Password" type="password" required autoComplete="off" />
        </div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Table">
          <div className="overflow-x-auto rounded-xl border border-theme"><table className="w-full">
            <thead><tr>{['ID', 'Title', 'Status'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{[['TC-001', 'Login with valid details', 'PASSED'], ['TC-002', 'Login with wrong password', 'FAILED'], ['TC-003', 'Password of eight characters', 'NOT_RUN']].map(([a, b, c]) => (
              <tr key={a}><td className="td font-mono text-xs">{a}</td><td className="td">{b}</td><td className="td"><Badge value={c} /></td></tr>))}</tbody>
          </table></div>
        </Section>
        <Section title="Feedback">
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => toast('Test case saved')}><CircleCheck size={16} />Success message</button>
            <button className="btn" onClick={() => toast('Could not save the test case', 'error')}><CircleX size={16} />Error message</button>
            <button className="btn" onClick={() => confirm('Delete this example? Nothing real is deleted.')}><TriangleAlert size={16} />Confirm</button>
            <button className="btn" onClick={() => setOpen(true)}>Dialog</button>
          </div>
          <EmptyState icon={Bug}>No bugs match. Change the filters, or report a new bug.</EmptyState>
        </Section>
      </div>

      <Section title="Charts" note="Use the series colours in this order. Status charts use the status colours instead.">
        <div className="flex flex-wrap gap-4">{SERIES.map((t, i) => <span key={t} className="flex items-center gap-2 text-sm"><span className="size-4 rounded" style={{ background: `var(${t})` }} />Series {i + 1}</span>)}</div>
      </Section>

      <section className="hero h-44 rounded-2xl p-6"><BannerArt className="absolute inset-0 size-full" /><h2 className="relative text-xl font-semibold !text-white">Dashboard banner</h2><p className="relative mt-1 max-w-[14rem] text-sm text-white">The logo’s ring, behind the dashboard’s answer.</p></section>
      {open && <Modal title="Example dialog" onClose={() => setOpen(false)}><CardTitle>Dialogs hold one task</CardTitle><p className="text-sm text-2">Escape, the close button and Cancel all close a dialog without saving.</p></Modal>}
    </>
  );
}
