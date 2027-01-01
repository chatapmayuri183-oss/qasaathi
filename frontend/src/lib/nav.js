// One list of pages. Each page has ONE permanent way in: the sidebar (NAV_GROUPS) or the top bar (TOP_BAR_PAGES).
import {
  LayoutDashboard, FolderKanban, ClipboardList, ClipboardCheck, Bug, Webhook, Bot, Gauge, Sparkles, FileText,
  Database, ListChecks, Rocket, Compass, SearchCheck, CalendarClock, ShieldCheck, ChartColumn, Users, BookOpen, FileCode2, Settings,
} from 'lucide-react';

export const NAV_GROUPS = [
  { title: 'Overview', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, color: 'var(--m-dashboard)' },
    { to: '/projects', label: 'Projects', icon: FolderKanban, color: 'var(--m-projects)' },
  ] },
  { title: 'Plan & prepare', items: [
    { to: '/requirements', label: 'Requirements', icon: ClipboardList, color: 'var(--m-requirements)' },
    { to: '/test-data', label: 'Test Data Generator', icon: Database, color: 'var(--m-testdata)' },
    { to: '/documents', label: 'Documents', icon: FileText, color: 'var(--m-documents)' },
  ] },
  { title: 'Design & execute', items: [
    { to: '/test-cases', label: 'Test Cases', icon: ClipboardCheck, color: 'var(--m-testcases)' },
    { to: '/test-runs', label: 'Test Runs', icon: ListChecks, color: 'var(--m-testcases)' },
    { to: '/sessions', label: 'Exploratory Sessions', icon: Compass, color: 'var(--m-testcases)' },
    { to: '/schedules', label: 'Schedules', icon: CalendarClock, color: 'var(--m-testcases)' },
  ] },
  { title: 'Specialised testing', items: [
    { to: '/api-testing', label: 'API Testing', icon: Webhook, color: 'var(--m-api)' },
    { to: '/automation', label: 'Automation Lab', icon: Bot, color: 'var(--m-automation)' },
    { to: '/performance', label: 'Performance Testing', icon: Gauge, color: 'var(--m-performance)' },
    { to: '/security', label: 'Security Testing', icon: ShieldCheck, color: 'var(--m-security)' },
  ] },
  { title: 'Track & release', items: [
    { to: '/bugs', label: 'Bug Management', icon: Bug, color: 'var(--m-bugs)' },
    { to: '/releases', label: 'Releases', icon: Rocket, color: 'var(--m-reports)' },
    { to: '/testing-gaps', label: 'Testing Gaps', icon: SearchCheck, color: 'var(--m-reports)' },
    { to: '/reports', label: 'Reports & Analytics', icon: ChartColumn, color: 'var(--m-reports)' },
  ] },
  { title: 'AI help', items: [
    { to: '/ai-assistant', label: 'AI QA Assistant', icon: Sparkles, color: 'var(--m-ai)' },
  ] },
  { title: 'Workspace', items: [
    { to: '/users', label: 'User Management', icon: Users, color: 'var(--m-admin)', admin: true },
    { to: '/api-docs', label: 'API Docs', icon: FileCode2, color: 'var(--m-admin)' },
  ] },
];

/** Opened from the top bar, so they are not repeated in the sidebar. Search and the documentation still list them. */
export const TOP_BAR_PAGES = [
  { to: '/docs', label: 'Documentation', icon: BookOpen, color: 'var(--m-documents)' }, // question mark icon
  { to: '/settings', label: 'Settings', icon: Settings, color: 'var(--m-admin)' }, // account menu
];

export const navFor = (role) => NAV_GROUPS
  .map((g) => ({ ...g, items: g.items.filter((i) => !i.admin || role === 'ADMIN') }))
  .filter((g) => g.items.length);

export const NAV_ITEMS = [...NAV_GROUPS.flatMap((g) => g.items), ...TOP_BAR_PAGES];
/** The page a path belongs to: /bugs/SHOP-BUG-001 belongs to /bugs. */
export const navItem = (path) => { const first = `/${path.split('/')[1]}`; return NAV_ITEMS.find((i) => i.to === (first === '/activity' ? '/projects' : first)); };
