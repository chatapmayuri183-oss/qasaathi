import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { UiProvider } from './components/ui.jsx';
import { applyTheme } from './lib/theme.js';
import './index.css';

applyTheme(); // index.html already applied it before the first paint; this keeps both in step.

// After a new version goes live, an open tab may ask for a page file that no longer exists. Reload once to get the new one.
window.addEventListener('vite:preloadError', (e) => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('tp-reload') || 0) < 60_000) return;
    sessionStorage.setItem('tp-reload', String(Date.now()));
  } catch { return; }
  e.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <UiProvider><ErrorBoundary whole><App /></ErrorBoundary></UiProvider>
    </BrowserRouter>
  </StrictMode>,
);
