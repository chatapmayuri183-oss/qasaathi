import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { UiProvider } from './components/ui.jsx';
import { applyTheme } from './lib/theme.js';
import './index.css';

applyTheme(); // index.html already applied it before the first paint; this keeps both in step.

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <UiProvider><App /></UiProvider>
    </BrowserRouter>
  </StrictMode>,
);
