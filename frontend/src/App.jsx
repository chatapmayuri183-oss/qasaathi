import { Suspense, createContext, lazy, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, FolderKanban, ChevronDown, ChevronLeft, ChevronsLeft, ChevronsRight, CircleHelp, LogOut, Menu, Monitor, Moon, Search, Settings as SettingsIcon, Sun } from 'lucide-react';
import { Logo } from './components/Logo.jsx';
import { api, findSession, label, store, dateTime } from './lib/api.js';
import { NAV_ITEMS, navFor, navItem } from './lib/nav.js';
import { clearAllDrafts, rememberPage, takeRememberedPage } from './lib/drafts.js';
import { projectKeyOf } from './lib/filters.js';
import { useTheme } from './lib/theme.js';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { WakingNotice, useLoad } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
// Every page is loaded when it is opened, so the login page does not wait for code it does not need.
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Projects = lazy(() => import('./pages/Projects.jsx'));
const Requirements = lazy(() => import('./pages/Requirements.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const TestData = lazy(() => import('./pages/TestData.jsx'));
const Documents = lazy(() => import('./pages/Documents.jsx'));
const Security = lazy(() => import('./pages/Security.jsx'));
const Automation = lazy(() => import('./pages/Automation.jsx'));
const Performance = lazy(() => import('./pages/Performance.jsx'));
const ApiDocs = lazy(() => import('./pages/ApiDocs.jsx'));
const Docs = lazy(() => import('./pages/Docs.jsx'));
const TestCases = lazy(() => import('./pages/TestCases.jsx'));
const TestRuns = lazy(() => import('./pages/TestRuns.jsx'));
const ProjectPage = lazy(() => import('./pages/ProjectPage.jsx'));
const TestingGaps = lazy(() => import('./pages/TestingGaps.jsx'));
const Releases = lazy(() => import('./pages/Releases.jsx'));
const Sessions = lazy(() => import('./pages/Sessions.jsx'));
const Schedules = lazy(() => import('./pages/Schedules.jsx'));
const ActivityLog = lazy(() => import('./pages/ActivityLog.jsx'));
const ReleasePage = lazy(() => import('./pages/ReleasePage.jsx'));
const Invite = lazy(() => import('./pages/Invite.jsx'));
const SharedRelease = lazy(() => import('./pages/SharedRelease.jsx'));
const Bugs = lazy(() => import('./pages/Bugs.jsx'));
const ApiTester = lazy(() => import('./pages/ApiTester.jsx'));
const Users = lazy(() => import('./pages/Users.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const AiAssistant = lazy(() => import('./pages/AiAssistant.jsx'));
const DesignSystem = lazy(() => import('./pages/DesignSystem.jsx'));

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export default function App() {
  // A shared release page and an invitation open for anyone who has the link, logged in or not.
  if (/^\/(share|invite)\//.test(useLocation().pathname)) {
    return <Suspense fallback={<Splash />}><Routes><Route path="/share/releases/:token" element={<SharedRelease />} /><Route path="/invite/:token" element={<Invite />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></Suspense>;
  }
  return <Site />;
}

function Site() {
  const [user, setUser] = useState(undefined);
  const [slow, setSlow] = useState(false); // the server is still starting
  const session = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    session.current ||= findSession();
    session.current.then(setUser).catch(() => { rememberPage(); setUser(null); }); // a link opened while logged out is opened after login
    const timer = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(timer);
  }, []);
  const waking = user === undefined;
  // On the login page the form appears while the server starts, so people can type instead of watching a loading screen.
  if (waking && !(slow && pathname === '/login')) return <Splash slow={slow} />;
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={setUser} waking={waking} session={session} />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return <Shell user={user} setUser={setUser} />;
}

const Splash = ({ slow }) => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-5 px-5">
    <Logo large />
    {slow ? <div className="w-full max-w-sm"><WakingNotice /></div> : <span className="animate-pulse text-sm text-2">Loading…</span>}
  </div>
);

const PageLoading = () => <div className="card space-y-3" aria-busy="true"><span className="sr-only">Loading…</span>{[40, 90, 70].map((w) => <div key={w} className="h-3 animate-pulse rounded surface-2" style={{ width: `${w}%` }} />)}</div>;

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

  // A link to one bug, test case or run opens in the project it belongs to, whichever project was open before.
  const linkedKey = projectKeyOf(location.pathname);
  const linked = linkedKey && projects.data?.find((p) => p.key === linkedKey);
  useEffect(() => { if (linked) { setSelected(linked.id); store.set('project', linked.id); } }, [linked?.id]);
  const project = linked || projects.data?.find((p) => p.id === selected) || projects.data?.[0] || null;
  const selectProject = (id) => { setSelected(id); store.set('project', id); };
  // Filters and open items belong to one project, so changing it on a page starts from the plain list.
  const changeProject = (id) => { selectProject(id); const page = location.pathname.split('/')[1]; navigate(page === 'projects' ? `/projects/${projects.data.find((p) => p.id === id).key}` : `/${page}`, { replace: true }); };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); clearAllDrafts(); setUser(null); navigate('/login'); };
  const toggleCollapsed = () => setCollapsed((c) => { store.set('sidebar', c ? 'open' : 'collapsed'); return !c; });

  const needsProject = (element) => {
    if (!projects.data) return <p className="text-sm text-2">{projects.error || 'Loading…'}</p>;
    if (!project) return <div className="card text-sm">Create a project first. <NavLink className="text-brand underline" to="/projects">Go to Projects</NavLink></div>;
    if (linkedKey && !linked) return <div className="card text-sm">This link belongs to project {linkedKey}, which you cannot open. Ask its owner to add you as a member.</div>;
    // The key remounts the page when the project changes, so no data leaks between projects.
    return (
      <div key={project.id} className="space-y-5">
        <ProjectScope project={project} projects={projects.data} onChange={changeProject} />
        {element}
      </div>
    );
  };

  return (
    <AppContext.Provider value={{ user, setUser, project, projects, selectProject, canCreate: user.role !== 'VIEWER', readOnly: !['LEAD', 'TESTER'].includes(project?.myRole), bugsReadOnly: !project || project.myRole === 'VIEWER', owner: project?.myRole === 'LEAD' }}>
      <div className="min-h-screen lg:flex">
        {/* Laptop and desktop: sidebar always visible, can shrink to icons. */}
        <aside className={`sticky top-0 hidden h-screen shrink-0 border-r border-theme print:!hidden lg:block ${collapsed ? 'w-[76px]' : 'w-[264px]'} transition-[width] duration-200`}
          style={{ background: 'var(--sidebar)' }} aria-label="Main navigation">
          <Sidebar user={user} project={project} collapsed={collapsed} onToggle={toggleCollapsed} />
        </aside>

        {/* Phone and tablet: the sidebar slides over part of the page, with a close arrow. */}
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Main navigation">
            <button className="absolute inset-0 h-full w-full cursor-default bg-[rgb(14_14_44/.5)] backdrop-blur-[2px]" style={{ animation: 'tp-fade .15s ease-out' }}
              onClick={() => setDrawer(false)} aria-hidden="true" tabIndex={-1} />
            <aside className="absolute inset-y-0 left-0 border-r border-theme shadow-2xl" style={{ background: 'var(--sidebar)', width: 'min(300px, max(55vw, 264px))', animation: 'tp-slide-in .2s ease-out' }}>
              <Sidebar user={user} project={project} onClose={() => setDrawer(false)} />
            </aside>
          </div>
        )}

        <div className="module-glow flex min-w-0 flex-1 flex-col" style={{ '--module': navItem(location.pathname)?.color }}>
          <header className="sticky top-0 z-30 flex items-center gap-1 border-b border-theme px-3 py-2.5 print:hidden sm:gap-1.5 sm:px-5 lg:px-6"
            style={{ background: 'color-mix(in oklab, var(--topbar) 82%, transparent)', backdropFilter: 'saturate(1.5) blur(14px)' }}>
            <button className="btn-ghost lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer}><Menu size={20} /></button>
            <span className="lg:hidden"><Link to="/" aria-label="Plimsure home"><Logo compact /></Link></span>
            <PageSearch role={user.role} />
            <span className="hidden md:ml-auto md:block" />
            <NavLink to="/docs" className="btn-ghost" title="Documentation" aria-label="Documentation"
              style={({ isActive }) => (isActive ? { background: 'var(--nav-active-bg)', color: 'var(--brand)' } : undefined)}><CircleHelp size={19} /></NavLink>
            <ThemeSwitcher />
            <NotificationBell />
            <UserMenu user={user} onLogout={logout} />
          </header>
          <main key={location.pathname.split('/')[1]} className="page-in mx-auto w-full max-w-[1600px] flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
            <ErrorBoundary at={location.pathname}>
            <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/projects/:key" element={needsProject(<ProjectPage />)} />
              <Route path="/releases" element={needsProject(<Releases />)} />
              <Route path="/requirements/:code?" element={needsProject(<Requirements />)} />
              <Route path="/reports" element={needsProject(<Reports />)} />
              <Route path="/test-data" element={needsProject(<TestData />)} />
              <Route path="/documents" element={needsProject(<Documents />)} />
              <Route path="/security" element={<Security />} />
              <Route path="/automation" element={needsProject(<Automation />)} />
              <Route path="/performance" element={needsProject(<Performance />)} />
              <Route path="/test-cases/:code?" element={needsProject(<TestCases />)} />
              <Route path="/test-runs/:code?" element={needsProject(<TestRuns />)} />
              <Route path="/testing-gaps" element={needsProject(<TestingGaps />)} />
              <Route path="/schedules" element={needsProject(<Schedules />)} />
              <Route path="/activity" element={needsProject(<ActivityLog />)} />
              <Route path="/sessions/:code?" element={needsProject(<Sessions />)} />
              <Route path="/releases/:key/:id" element={needsProject(<ReleasePage />)} />
              <Route path="/bugs/:code?" element={needsProject(<Bugs />)} />
              <Route path="/api-testing" element={needsProject(<ApiTester />)} />
              <Route path="/ai-assistant" element={needsProject(<AiAssistant />)} />
              {user.role === 'ADMIN' && <Route path="/users" element={<Users />} />}
              <Route path="/settings" element={<Settings />} />
              <Route path="/docs" element={<Docs />} />
              <Route path="/api-docs" element={<ApiDocs />} />
              <Route path="/design-system" element={<DesignSystem />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/login" element={<BackToPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </AppContext.Provider>
  );
}

/** After logging in again: back to the page that was open when the login expired. */
function BackToPage() {
  const [page] = useState(takeRememberedPage);
  return <Navigate to={page} replace />;
}

function Sidebar({ user, project, collapsed = false, onToggle, onClose }) {
  const { pathname } = useLocation();
  const onProject = /^\/(projects\/.|activity)/.test(pathname); // the project's own page and its activity log
  const current = onProject ? null : navItem(pathname)?.to;
  const groups = navFor(user.role);
  return (
    <div className="flex h-full flex-col">
      <div className={`flex h-[61px] shrink-0 items-center ${collapsed ? 'justify-center px-2' : 'justify-between pl-5 pr-3'}`}>
        <Link to="/" aria-label="Plimsure home"><Logo compact={collapsed} /></Link>
        {onClose && <button className="btn-ghost !px-2" onClick={onClose} aria-label="Close menu" title="Close menu"><ChevronLeft size={20} /></button>}
      </div>
      <nav className="flex-1 space-y-3 overflow-y-auto px-3 pb-3 pt-1">
        {project && (
          <Link to={`/projects/${project.key}`} aria-current={onProject ? 'page' : undefined} aria-label={`Current project: ${project.name}`} title={project.name}
            className={`flex items-center gap-3 rounded-xl border border-theme transition-colors hover:border-[var(--brand)] ${collapsed ? 'justify-center p-1.5' : 'px-3 py-2'}`}
            style={{ background: onProject ? 'var(--nav-active-bg)' : 'var(--card)', ...(onProject && { boxShadow: 'inset 3px 0 0 var(--mint-line)' }) }}>
            <span className="grid h-8 min-w-8 shrink-0 place-items-center rounded-lg px-1 text-xs font-semibold" style={{ background: 'var(--brand-soft)', color: 'var(--nav-active-text)' }}>{project.key.slice(0, 4)}</span>
            {!collapsed && <span className="min-w-0"><span className="block text-xs text-2">Current project</span><span className="block truncate text-sm font-semibold text-[color:var(--heading)]">{project.name}</span></span>}
          </Link>
        )}
        {groups.map((g) => (
          <div key={g.title}>
            {collapsed ? <div className="mx-3 mb-2 border-t border-theme first:hidden" /> : <p className="group-label mb-0.5 px-3">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map(({ to, label: text, icon: Icon, color }) => (
                <li key={to}>
                  <Link to={to} aria-current={current === to ? 'page' : undefined} title={collapsed ? text : undefined} aria-label={collapsed ? text : undefined}
                    className={`group relative flex items-center gap-3 rounded-lg py-[7px] text-sm lg:py-[5px] font-medium transition-colors hover:bg-[var(--nav-hover)] ${collapsed ? 'justify-center px-2' : 'px-3'}`}
                    style={current === to ? { background: 'var(--nav-active-bg)', color: 'var(--heading)', boxShadow: 'var(--shadow-sm), inset 3px 0 0 var(--mint-line)' } : { color: 'var(--text-2)' }}>
                    <Icon size={18} strokeWidth={current === to ? 2.2 : 1.9} className="shrink-0" style={current === to ? { color } : undefined} />
                    {!collapsed && <span className="truncate group-hover:text-[color:var(--text)]">{text}</span>}
                  </Link>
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
      <div className="seg-group" role="radiogroup" aria-label="Theme">
        {THEME_OPTIONS.map(([value, text, Icon]) => (
          <button key={value} role="radio" aria-checked={theme === value} onClick={() => setTheme(value)}
            className={theme === value ? 'seg-on' : 'seg'}><Icon size={15} />{text}</button>
        ))}
      </div>
    );
  }
  const Current = THEME_OPTIONS.find(([v]) => v === theme)[2];
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost" onClick={() => setOpen(!open)} aria-label={`Theme: ${theme}`} aria-haspopup="menu" aria-expanded={open} title="Theme"><Current size={18} /></button>
      {open && (
        <div role="menu" aria-label="Theme" className="pop absolute right-0 z-40 mt-2 w-40 popover">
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
        <span className="grid size-8 place-items-center rounded-full text-xs font-semibold text-white" style={{ background: 'linear-gradient(135deg, var(--hero-3), var(--hero-2))' }}>{initials}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-36 truncate text-sm font-medium">{user.name}</span>
          <span className="block text-xs text-2">{label(user.role)}</span>
        </span>
        <ChevronDown size={14} className={`hidden text-2 transition-transform md:block ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" aria-label="Account" className="pop absolute right-0 z-40 mt-2 w-64 popover">
          <div className="border-b border-theme px-3 pb-3 pt-2">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-2">{user.email}</p>
            <span className="mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: 'var(--brand-soft)', color: 'var(--nav-active-text)' }}>{label(user.role)}</span>
          </div>
          <div className="py-1">
            <Link role="menuitem" to="/settings" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-[var(--nav-hover)]"><SettingsIcon size={16} />Settings</Link>
          </div>
          <div className="border-t border-theme pt-1">
            <button role="menuitem" onClick={onLogout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium hover:bg-[var(--nav-hover)]">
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
    <div className="sm:relative" ref={ref}>
      <button className="btn-ghost relative" onClick={toggle} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ''}`} aria-expanded={open}>
        <Bell size={18} />
        {data.unread > 0 && <span className="absolute right-0.5 top-0.5 grid min-w-[18px] place-items-center rounded-full px-1 text-xs font-semibold leading-[18px] text-white ring-2 ring-[var(--bg)]" style={{ background: 'var(--brand-btn)' }} data-testid="unread-count">{data.unread}</span>}
      </button>
      {open && (
        <div className="pop absolute inset-x-3 top-full z-40 mt-2 popover sm:left-auto sm:right-0 sm:w-88" role="dialog" aria-label="Notifications">
          <p className="border-b border-theme px-3 pb-2 pt-1.5 text-sm font-semibold">Notifications</p>
          {data.items.length === 0 ? <p className="px-3 py-6 text-center text-sm text-2">No notifications yet.</p> : (
            <ul className="max-h-96 space-y-0.5 overflow-y-auto pt-1">{data.items.map((n) => (
              <li key={n.id}><button className={`w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--nav-hover)] ${n.read ? '' : 'font-medium'}`}
                onClick={() => { setOpen(false); if (n.link) navigate(n.link); }}>
                <span className="flex items-start gap-2">{!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: 'var(--brand)' }} />}<span>{n.message}
                  <span className="block text-xs font-normal text-2">{dateTime(n.createdAt)}</span></span></span></button></li>
            ))}</ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Ctrl+K / ⌘K: finds test cases, bugs, requirements and runs by ID or words, and jumps to any page. */
function PageSearch({ role }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [found, setFound] = useState({ q: '', items: [] });
  const navigate = useNavigate();
  const ref = useDismiss(open, () => setOpen(false));
  const inputRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); setTimeout(() => inputRef.current?.focus(), 0); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const term = q.trim();
  useEffect(() => {
    if (term.length < 2) { setFound({ q: term, items: [] }); return undefined; }
    let live = true;
    const timer = setTimeout(() => api(`/search?q=${encodeURIComponent(term)}`).then((items) => live && setFound({ q: term, items })).catch(() => live && setFound({ q: term, items: [] })), 200);
    return () => { live = false; clearTimeout(timer); };
  }, [term]);
  const pages = NAV_ITEMS.filter((i) => (!i.admin || role === 'ADMIN') && (!term || i.label.toLowerCase().includes(term.toLowerCase()))).map((p) => ({ ...p, page: true }));
  const items = [...pages, ...found.items.map((r) => ({ ...r, to: r.link, label: r.title, icon: navItem(r.link)?.icon, color: navItem(r.link)?.color }))];
  const waiting = term.length > 1 && found.q !== term;
  const go = (to) => { setOpen(false); setQ(''); navigate(to); };
  const typed = (e) => { setQ(e.target.value); setActive(0); setOpen(true); };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && items[active]) go(items[active].to);
    if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur(); }
  };
  const NAME = 'Find anything or jump to page';
  return (
    <div className="ml-auto md:relative md:ml-0" ref={ref}>
      <button className="btn-ghost md:hidden" onClick={() => setOpen(true)} aria-label={NAME}><Search size={18} /></button>
      <label className="relative hidden md:block">
        <span className="sr-only">{NAME}</span>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-2" />
        <input ref={inputRef} className="input !w-52 !py-1.5 !pl-9 !pr-14 lg:!w-80" placeholder="Find a test, bug or page…" value={q}
          onFocus={() => setOpen(true)} onChange={typed} onKeyDown={onKeyDown} aria-expanded={open} aria-controls="page-search-list" role="combobox" />
        <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-theme px-1.5 text-xs text-2">Ctrl K</kbd>
      </label>
      {open && (
        <div className="pop absolute inset-x-3 top-full z-40 mt-2 popover md:left-0 md:right-auto md:w-[28rem]">
          <input className="input mb-1.5 md:hidden" placeholder="Find a test, bug or page…" value={q} onChange={typed} onKeyDown={onKeyDown} aria-label={NAME} autoFocus />
          <ul id="page-search-list" role="listbox" className="max-h-96 overflow-y-auto">
            {items.length === 0 && <li className="px-3 py-4 text-center text-sm text-2">{waiting ? 'Searching…' : `Nothing matches “${q}”.`}</li>}
            {items.map(({ to, label: text, icon: Icon, color, page, code, type, project, status }, i) => (
              <li key={to} role="option" aria-selected={i === active}>
                <button onMouseEnter={() => setActive(i)} onClick={() => go(to)} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm"
                  style={i === active ? { background: 'var(--nav-hover)' } : undefined}>
                  <span className="chip size-7 !rounded-md" style={{ '--chip': color }}><Icon size={15} /></span>
                  {page ? text : <span className="min-w-0"><span className="block truncate">{text}</span><span className="block text-xs text-2">{type} · {code}{status && ` · ${label(status)}`} · project {project}</span></span>}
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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm print:hidden">
      <span className="flex items-center gap-2 font-medium"><FolderKanban size={16} className="text-brand" />Project</span>
      <select className="input !w-auto min-w-0 max-w-full !py-1.5 font-medium" aria-label="Current project" value={project.id} onChange={(e) => onChange(e.target.value)}>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.key} — {p.name}</option>)}
      </select>
      <span className="text-xs text-2">Everything on this page belongs only to <b>{project.key}</b>. Other projects never mix in.</span>
    </div>
  );
}
