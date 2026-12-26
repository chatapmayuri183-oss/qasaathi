import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { UiProvider } from './components/ui.jsx';
import { store } from './lib/api.js';
import './index.css';

const dark = store.get('theme') ? store.get('theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.classList.toggle('dark', dark);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <UiProvider><App /></UiProvider>
    </BrowserRouter>
  </StrictMode>,
);
