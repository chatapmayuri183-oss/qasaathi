import { Suspense, createContext, lazy, useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, label, store } from './lib/api.js';
import { useLoad } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import { Bell } from 'lucide-react';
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
import TestCases from './pages/TestCases.jsx';
import Bugs from './pages/Bugs.jsx';
import ApiTester from './pages/ApiTester.jsx';
// Loaded only when opened: it carries the Markdown, Word and Excel code.
const AiAssistant = lazy(() => import('./pages/AiAssistant.jsx'));
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => { api('/auth/me').then(setUser).catch(() => setUser(null)); }, []);
  if (user === undefined) return <p className="p-8 text-sm text-slate-500">Loading…</p>;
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

function Shell({ user, setUser }) {
  const projects = useLoad('/projects');
  const [selected, setSelected] = useState(store.get('project'));
  const [menu, setMenu] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => setMenu(false), [location.pathname]);

  const project = projects.data?.find((p) => p.id === selected) || projects.data?.[0] || null;
  const selectProject = (id) => { setSelected(id); store.set('project', id); };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); navigate('/login'); };

  const nav = [['/', 'Dashboard'], ['/projects', 'Projects'], ['/requirements', 'Requirements'], ['/test-cases', 'Test Cases'], ['/bugs', 'Bug Management'],
    ['/api-testing', 'API Testing'], ['/automation', 'Automation Lab'], ['/performance', 'Performance Testing'], ['/ai-assistant', 'AI QA Assistant'], ['/documents', 'Documents'], ['/test-data', 'Test Data Generator'], ['/security', 'Security Testing'], ['/reports', 'Reports & Analytics'], ...(user.role === 'ADMIN' ? [['/users', 'User Management']] : []), ['/api-docs', 'API Docs'], ['/settings', 'Settings']];

  const needsProject = (element) => {
    if (!projects.data) return <p className="text-sm text-slate-500">{projects.error || 'Loading…'}</p>;
    if (!project) return <div className="card text-sm">Create a project first. <NavLink className="text-indigo-600 underline" to="/projects">Go to Projects</NavLink></div>;
    // The key remounts the page when the project changes, so no data leaks between projects.
    return <div key={project.id}>{element}</div>;
  };

  return (
    <AppContext.Provider value={{ user, setUser, project, projects, selectProject, readOnly: user.role === 'VIEWER' }}>
      <div className="min-h-screen md:flex">
        <aside className={`${menu ? 'block' : 'hidden'} print:!hidden border-r border-slate-200 bg-white p-4 md:block md:w-56 md:shrink-0 dark:border-slate-800 dark:bg-slate-900`}>
          <p className="mb-4 text-lg font-bold text-indigo-600">TestPilot AI</p>
          <nav className="space-y-1">
            {nav.map(([to, text]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) =>
                `block rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-indigo-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>{text}</NavLink>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="flex flex-wrap items-center gap-3 print:hidden border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <button className="btn md:hidden" onClick={() => setMenu(!menu)} aria-label="Toggle menu">☰</button>
            {project && (
              <select className="input !w-auto" aria-label="Current project" value={project.id} onChange={(e) => selectProject(e.target.value)}>
                {projects.data.map((p) => <option key={p.id} value={p.id}>{p.key} — {p.name}</option>)}
              </select>
            )}
            <span className="ml-auto" />
            <NotificationBell />
            <span className="text-sm text-slate-500">{user.name} · {label(user.role)}</span>
            <button className="btn" onClick={logout}>Log out</button>
          </header>
          <main className="space-y-4 p-4">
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

function NotificationBell() {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const load = () => api('/notifications').then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, []);
  const toggle = async () => {
    setOpen(!open);
    if (!open && data.unread) { await api('/notifications/read', { method: 'POST', body: {} }).catch(() => {}); setData((d) => ({ ...d, unread: 0 })); }
  };
  return (
    <div className="relative">
      <button className="btn relative" onClick={toggle} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ''}`} aria-expanded={open}>
        <Bell size={16} />
        {data.unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs text-white" data-testid="unread-count">{data.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900" role="dialog" aria-label="Notifications">
          {data.items.length === 0 ? <p className="p-2 text-sm text-slate-500">No notifications yet.</p> : (
            <ul className="max-h-96 space-y-1 overflow-y-auto">{data.items.map((n) => (
              <li key={n.id}><button className={`w-full rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800 ${n.read ? '' : 'font-medium'}`}
                onClick={() => { setOpen(false); if (n.link) navigate(n.link); }}>
                {n.message}<span className="block text-xs font-normal text-slate-500">{new Date(n.createdAt).toLocaleString()}</span></button></li>
            ))}</ul>
          )}
        </div>
      )}
    </div>
  );
}
