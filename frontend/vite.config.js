import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// "npm run dev" opens the app in Chrome once it is ready (like Live Server).
// Not during automated tests (VITE_NO_OPEN=1) or on CI. Another browser: set BROWSER, e.g. BROWSER=msedge.
const autoOpen = !process.env.CI && process.env.VITE_NO_OPEN !== '1';
if (autoOpen && !process.env.BROWSER) process.env.BROWSER = 'chrome';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, open: autoOpen, proxy: { '^/api/': 'http://localhost:4000', '^/demo(/|$)': 'http://localhost:4000' } },
});
