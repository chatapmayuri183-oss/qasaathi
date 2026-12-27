import { Suspense, createContext, lazy, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, BookOpen, FolderKanban, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp, Home, LogOut, Menu, Monitor, Moon, Search, Settings as SettingsIcon, Sun } from 'lucide-react';
import { api, label, store } from './lib/api.js';
import { NAV_ITEMS, navFor, navItem } from './lib/nav.js';
import { useTheme } from './lib/theme.js';
import { useLoad } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Projects from './pages/Projects.jsx';
import Requirements from './pages/Requirements.jsx';
import Reports from './pages/Reports.jsx';
import TestData from './pages/TestData.jsx';
import Documents from './pages/Documents.jsx';
import Security from './pages/Security.jsx';
import Automation from './pages/Automation.jsx';
import Performance from './pages/Performance.jsx';
import ApiDocs from './pages/ApiDocs.jsx';
import Docs from './pages/Docs.jsx';
import TestCases from './pages/TestCases.jsx';
import Bugs from './pages/Bugs.jsx';
import ApiTester from './pages/ApiTester.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
// Loaded only when opened: it carries the Markdown, Word and Excel code.
const AiAssistant = lazy(() => import('./pages/AiAssistant.jsx'));

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => { api('/auth/me').then(setUser).catch(() => setUser(null)); }, []);
  if (user === undefined) return <Splash />;
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={setUser} />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return <Shell user={user} setUser={setUser} />;
}

const Splash = () => (
  <div className="flex min-h-screen items-center justify-center">
    <div className="flex items-center gap-3 text-sm text-slate-500"><Logo /><span className="animate-pulse">Loading…</span></div>
  </div>
);

export const Logo = ({ compact = false }) => (
  <span className="flex items-center gap-2.5">
    <span className="grid size-8 shrink-0 place-items-center rounded-lg text-white shadow-sm" style={{ background: 'linear-gradient(135deg, var(--brand-btn), var(--teal))' }} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 13l5 5L20 7" /></svg>
    </span>
    {!compact && <span className="text-[15px] font-semibold tracking-tight">TestPilot <span className="text-brand">AI</span></span>}
  </span>
);

/** Closes a pop-up on outside click or Escape. */
function useDismiss(open, close) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, close]);
  return ref;
}

function Shell({ user, setUser }) {
  const projects = useLoad('/projects');
  const [selected, setSelected] = useState(store.get('project'));
  const [drawer, setDrawer] = useState(false); // phones and tablets
  const [collapsed, setCollapsed] = useState(store.get('sidebar') === 'collapsed'); // laptops and desktops
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [drawer]);

  const project = projects.data?.find((p) => p.id === selected) || projects.data?.[0] || null;
  const selectProject = (id) => { setSelected(id); store.set('project', id); };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); navigate('/login'); };
  const toggleCollapsed = () => setCollapsed((c) => { store.set('sidebar', c ? 'open' : 'collapsed'); return !c; });

  const needsProject = (element) => {
    if (!projects.data) return <p className="text-sm text-slate-500">{projects.error || 'Loading…'}</p>;
    if (!project) return <div className="card text-sm">Create a project first. <NavLink className="text-brand underline" to="/projects">Go to Projects</NavLink></div>;
    // The key remounts the page when the project changes, so no data leaks between projects.
    return (
      <div key={project.id} className="space-y-4">
        <ProjectScope project={project} projects={projects.data} onChange={selectProject} />
        {element}
      </div>
    );
  };

  return (
    <AppContext.Provider value={{ user, setUser, project, projects, selectProject, readOnly: user.role === 'VIEWER' }}>
      <div className="min-h-screen lg:flex">
        {/* Laptop and desktop: sidebar always visible, can shrink to icons. */}
        <aside className={`sticky top-0 hidden h-screen shrink-0 border-r border-theme print:!hidden lg:block ${collapsed ? 'w-[72px]' : 'w-60'} transition-[width] duration-200`}
          style={{ background: 'var(--sidebar)' }} aria-label="Main navigation">
          <Sidebar user={user} collapsed={collapsed} onToggle={toggleCollapsed} />
        </aside>

        {/* Phone and tablet: the sidebar slides over part of the page, with a close arrow. */}
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Main navigation">
            <button className="absolute inset-0 h-full w-full cursor-default bg-[rgb(8_12_24/.45)] backdrop-blur-[2px]" style={{ animation: 'tp-fade .15s ease-out' }}
              onClick={() => setDrawer(false)} aria-hidden="true" tabIndex={-1} />
            <aside className="absolute inset-y-0 left-0 border-r border-theme shadow-2xl" style={{ background: 'var(--sidebar)', width: 'min(300px, max(55vw, 248px))', animation: 'tp-slide-in .2s ease-out' }}>
              <Sidebar user={user} onClose={() => setDrawer(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-theme px-3 py-2.5 print:hidden sm:gap-3 sm:px-5"
            style={{ background: 'color-mix(in oklab, var(--topbar) 88%, transparent)', backdropFilter: 'saturate(1.4) blur(10px)' }}>
            <button className="btn-ghost lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer}><Menu size={20} /></button>
            <span className="lg:hidden"><Link to="/" aria-label="TestPilot AI home"><Logo compact /></Link></span>
            <Breadcrumb />
            <span className="ml-auto" />
            <PageSearch role={user.role} />
            <Link to="/docs" className="btn-ghost" title="Help and documentation" aria-label="Documentation"><CircleHelp size={19} /></Link>
            <ThemeSwitcher />
            <NotificationBell />
            <UserMenu user={user} onLogout={logout} />
          </header>
          <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 p-3 sm:p-5 lg:p-6">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/requirements" element={needsProject(<Requirements />)} />
              <Route path="/reports" element={needsProject(<Reports />)} />
              <Route path="/test-data" element={needsProject(<TestData />)} />
              <Route path="/documents" element={needsProject(<Documents />)} />
              <Route path="/security" element={<Security />} />
              <Route path="/automation" element={needsProject(<Automation />)} />
              <Route path="/performance" element={needsProject(<Performance />)} />
              <Route path="/test-cases" element={needsProject(<TestCases />)} />
              <Route path="/bugs" element={needsProject(<Bugs />)} />
              <Route path="/api-testing" element={needsProject(<ApiTester />)} />
              <Route path="/ai-assistant" element={needsProject(<Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}><AiAssistant /></Suspense>)} />
              {user.role === 'ADMIN' && <Route path="/users" element={<Users />} />}
              <Route path="/settings" element={<Settings />} />
              <Route path="/docs" element={<Docs />} />
              <Route path="/api-docs" element={<ApiDocs />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </div>
    </AppContext.Provider>
  );
}

function Sidebar({ user, collapsed = false, onToggle, onClose }) {
  const groups = navFor(user.role);
  return (
    <div className="flex h-full flex-col">
      <div className={`flex h-[57px] shrink-0 items-center border-b border-theme ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
        <Link to="/" aria-label="TestPilot AI home"><Logo compact={collapsed} /></Link>
        {onClose && <button className="btn-ghost !px-2" onClick={onClose} aria-label="Close menu" title="Close menu"><ChevronLeft size={20} /></button>}
      </div>
      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
        {groups.map((g) => (
          <div key={g.title}>
            {collapsed ? <div className="mx-3 mb-2 border-t border-theme first:hidden" /> : <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map(({ to, label: text, icon: Icon, color }) => (
                <li key={to}>
                  <NavLink to={to} end={to === '/'} title={collapsed ? text : undefined} aria-label={collapsed ? text : undefined}
                    className={`group relative flex items-center gap-3 rounded-lg py-2.5 text-sm font-medium transition-colors hover:bg-[var(--nav-hover)] ${collapsed ? 'justify-center px-2' : 'px-3'}`}
                    style={({ isActive }) => (isActive ? { background: 'var(--nav-active-bg)', color: 'var(--nav-active-text)' } : { color: 'var(--text-2)' })}>
                    {({ isActive }) => (
                      <>
                        <Icon size={18} strokeWidth={isActive ? 2.1 : 1.8} className="shrink-0 transition-colors" style={{ color: isActive ? 'var(--brand)' : undefined }} />
                        {!collapsed && <span className="truncate group-hover:text-[color:var(--text)]">{text}</span>}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {onToggle && (
        <div className="border-t border-theme p-2.5">
          <button className="btn-ghost w-full justify-start" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronsRight size={18} className="mx-auto" /> : <><ChevronsLeft size={18} /><span>Collapse</span></>}
          </button>
        </div>
      )}
    </div>
  );
}

const THEME_OPTIONS = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]];

export function ThemeSwitcher({ full = false }) {
  const [theme, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  if (full) {
    return (
      <div className="inline-flex rounded-lg border border-theme p-1 surface-2" role="radiogroup" aria-label="Theme">
        {THEME_OPTIONS.map(([value, text, Icon]) => (
          <button key={value} role="radio" aria-checked={theme === value} onClick={() => setTheme(value)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${theme === value ? 'shadow-sm' : 'text-2 hover:text-[color:var(--text)]'}`}
            style={theme === value ? { background: 'var(--card)', color: 'var(--brand)' } : undefined}><Icon size={15} />{text}</button>
        ))}
      </div>
    );
  }
  const Current = THEME_OPTIONS.find(([v]) => v === theme)[2];
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost" onClick={() => setOpen(!open)} aria-label={`Theme: ${theme}`} aria-haspopup="menu" aria-expanded={open} title="Theme"><Current size={18} /></button>
      {open && (
        <div role="menu" aria-label="Theme" className="pop absolute right-0 z-40 mt-2 w-40 rounded-xl border border-theme p-1.5" style={{ background: 'var(--card)', boxShadow: 'var(--shadow-lg)' }}>
          {THEME_OPTIONS.map(([value, text, Icon]) => (
            <button key={value} role="menuitemradio" aria-checked={theme === value} onClick={() => { setTheme(value); setOpen(false); }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-[var(--nav-hover)]" style={theme === value ? { color: 'var(--brand)', fontWeight: 600 } : undefined}>
              <Icon size={16} />{text}{theme === value && <span className="ml-auto text-xs">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const initials = user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition hover:bg-[var(--nav-hover)]" onClick={() => setOpen(!open)}
        aria-label={`Account menu for ${user.name}`} aria-haspopup="menu" aria-expanded={open}>
        <span className="grid size-8 place-items-center rounded-full text-xs font-semibold text-white" style={{ background: 'linear-gradient(135deg, var(--accent-2), var(--brand-btn))' }}>{initials}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-36 truncate text-sm font-medium">{user.name}</span>
          <span className="block text-xs text-slate-500">{label(user.role)}</span>
        </span>
        <ChevronDown size={14} className={`hidden text-slate-500 transition-transform md:block ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" aria-label="Account" className="pop absolute right-0 z-40 mt-2 w-64 rounded-xl border border-theme p-1.5" style={{ background: 'var(--card)', boxShadow: 'var(--shadow-lg)' }}>
          <div className="border-b border-theme px-3 pb-3 pt-2">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
            <span className="mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: 'var(--brand-soft)', color: 'var(--nav-active-text)' }}>{label(user.role)}</span>
          </div>
          <div className="py-1">
            <Link role="menuitem" to="/settings" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-[var(--nav-hover)]"><SettingsIcon size={16} />Settings</Link>
            <Link role="menuitem" to="/docs" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-[var(--nav-hover)]"><BookOpen size={16} />Documentation</Link>
          </div>
          <div className="border-t border-theme pt-1">
            <button role="menuitem" onClick={onLogout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]" style={{ color: 'var(--danger)' }}>
              <LogOut size={16} />Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function NotificationBell() {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const navigate = useNavigate();
  const load = () => api('/notifications').then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, []);
  const toggle = async () => {
    setOpen(!open);
    if (!open && data.unread) { await api('/notifications/read', { method: 'POST', body: {} }).catch(() => {}); setData((d) => ({ ...d, unread: 0 })); }
  };
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost relative" onClick={toggle} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ''}`} aria-expanded={open}>
        <Bell size={18} />
        {data.unread > 0 && <span className="absolute right-0.5 top-0.5 grid min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold leading-[18px] text-white ring-2 ring-[var(--topbar)]" style={{ background: 'var(--danger)' }} data-testid="unread-count">{data.unread}</span>}
      </button>
      {open && (
        <div className="pop absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-theme p-1.5" style={{ background: 'var(--card)', boxShadow: 'var(--shadow-lg)' }} role="dialog" aria-label="Notifications">
          <p className="border-b border-theme px-3 pb-2 pt-1.5 text-sm font-semibold">Notifications</p>
          {data.items.length === 0 ? <p className="px-3 py-6 text-center text-sm text-slate-500">No notifications yet.</p> : (
            <ul className="max-h-96 space-y-0.5 overflow-y-auto pt-1">{data.items.map((n) => (
              <li key={n.id}><button className={`w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--nav-hover)] ${n.read ? '' : 'font-medium'}`}
                onClick={() => { setOpen(false); if (n.link) navigate(n.link); }}>
                <span className="flex items-start gap-2">{!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: 'var(--brand)' }} />}<span>{n.message}
                  <span className="block text-xs font-normal text-slate-500">{new Date(n.createdAt).toLocaleString()}</span></span></span></button></li>
            ))}</ul>
          )}
        </div>
      )}
    </div>
  );
}

function Breadcrumb() {
  const item = navItem(useLocation().pathname);
  return (
    <div aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-sm xl:flex">
      <Link to="/" className="text-slate-500 hover:text-[color:var(--text)]" aria-label="Dashboard"><Home size={16} /></Link>
      {item && item.to !== '/' && <><ChevronRight size={14} className="text-slate-400" /><span className="font-medium">{item.label}</span></>}
      {item?.to === '/' && <><ChevronRight size={14} className="text-slate-400" /><span className="font-medium">Overview</span></>}
    </div>
  );
}

/** Ctrl+K / ⌘K: jump to any page by typing part of its name. */
function PageSearch({ role }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const ref = useDismiss(open, () => setOpen(false));
  const inputRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); setTimeout(() => inputRef.current?.focus(), 0); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const term = q.trim().toLowerCase();
  const items = NAV_ITEMS.filter((i) => (!i.admin || role === 'ADMIN') && (!term || i.label.toLowerCase().includes(term)));
  const go = (to) => { setOpen(false); setQ(''); navigate(to); };
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost md:hidden" onClick={() => { setOpen(true); setTimeout(() => inputRef.current?.focus(), 0); }} aria-label="Jump to page"><Search size={18} /></button>
      <label className="relative hidden md:block">
        <span className="sr-only">Jump to page</span>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input ref={inputRef} className="input !w-52 !py-1.5 !pl-9 !pr-14 lg:!w-64" placeholder="Jump to a page…" value={q}
          onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && items[active]) go(items[active].to);
            if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur(); }
          }} aria-expanded={open} aria-controls="page-search-list" role="combobox" />
        <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-theme px-1.5 text-[10px] text-slate-500">Ctrl K</kbd>
      </label>
      {open && (
        <div className="pop absolute right-0 z-40 mt-2 w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-theme p-1.5" style={{ background: 'var(--card)', boxShadow: 'var(--shadow-lg)' }}>
          <input className="input mb-1.5 md:hidden" placeholder="Jump to a page…" value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && items[active]) go(items[active].to); }} aria-label="Jump to page" autoFocus />
          <ul id="page-search-list" role="listbox" className="max-h-80 overflow-y-auto">
            {items.length === 0 && <li className="px-3 py-4 text-center text-sm text-slate-500">No page matches “{q}”.</li>}
            {items.map(({ to, label: text, icon: Icon, color }, i) => (
              <li key={to} role="option" aria-selected={i === active}>
                <button onMouseEnter={() => setActive(i)} onClick={() => go(to)} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm"
                  style={i === active ? { background: 'var(--nav-hover)' } : undefined}>
                  <span className="grid size-7 place-items-center rounded-md" style={{ color, background: `color-mix(in oklab, ${color} 12%, transparent)` }}><Icon size={15} /></span>{text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Shown on every project page: which project the page reads from and saves to. */
function ProjectScope({ project, projects, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2 text-sm print:hidden"
      style={{ borderColor: 'color-mix(in oklab, var(--brand) 22%, var(--border))', background: 'color-mix(in oklab, var(--brand) 5%, var(--card))' }}>
      <span className="flex items-center gap-2 font-medium"><FolderKanban size={16} className="text-brand" />Project</span>
      <select className="input !w-auto min-w-0 max-w-full !py-1.5 font-medium" aria-label="Current project" value={project.id} onChange={(e) => onChange(e.target.value)}>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.key} — {p.name}</option>)}
      </select>
      <span className="text-xs text-slate-500">Everything on this page belongs only to <b>{project.key}</b>. Other projects never mix in.</span>
    </div>
  );
}
