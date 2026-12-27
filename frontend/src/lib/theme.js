// Theme: 'light' | 'dark' | 'system'. Saved in localStorage; index.html applies it before the first paint.
import { useEffect, useState } from 'react';
import { store } from './api.js';

const KEY = 'theme';
const THEMES = ['light', 'dark', 'system'];
const listeners = new Set();
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export const getTheme = () => (THEMES.includes(store.get(KEY)) ? store.get(KEY) : 'light');
export const isDark = (theme = getTheme()) => theme === 'dark' || (theme === 'system' && !!media?.matches);

export function applyTheme(theme = getTheme()) {
  document.documentElement.classList.toggle('dark', isDark(theme));
}

export function setTheme(theme) {
  if (!THEMES.includes(theme)) return;
  const root = document.documentElement;
  root.classList.add('theme-anim'); // smooth colour change only when the user switches
  store.set(KEY, theme);
  applyTheme(theme);
  listeners.forEach((fn) => fn(theme));
  setTimeout(() => root.classList.remove('theme-anim'), 300);
}

// Follow the operating system while 'system' is selected.
media?.addEventListener?.('change', () => { if (getTheme() === 'system') { applyTheme('system'); listeners.forEach((fn) => fn('system')); } });

/** [theme, setTheme, resolved] — re-renders when the theme or the OS preference changes. */
export function useTheme() {
  const [theme, set] = useState(getTheme);
  const [, force] = useState(0);
  useEffect(() => {
    const fn = (t) => { set(t); force((n) => n + 1); };
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  return [theme, setTheme, isDark(theme) ? 'dark' : 'light'];
}

/** Colours for charts, read from the CSS tokens so charts follow the theme. */
export const chartTheme = {
  grid: 'var(--chart-grid)', text: 'var(--chart-text)',
  tooltip: { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', boxShadow: 'var(--shadow-md)', fontSize: 12 },
  // Lighter fills for bars and slices; badges use the darker text tones.
  status: { PASSED: 'var(--st-passed-fill)', FAILED: 'var(--st-failed-fill)', BLOCKED: 'var(--st-blocked-fill)', SKIPPED: 'var(--st-skipped-fill)', NOT_RUN: 'var(--st-notrun-fill)', IN_PROGRESS: 'var(--st-progress-fill)',
    CRITICAL: 'var(--st-failed-fill)', HIGH: 'var(--st-blocked-fill)', MEDIUM: 'var(--st-progress-fill)', LOW: 'var(--st-skipped-fill)' },
  series: ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'],
};
