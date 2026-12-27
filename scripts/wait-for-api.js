// Used by "npm run dev": waits until the backend answers before the website starts,
// so the browser never asks a backend that is not listening yet (ECONNREFUSED).
const url = process.argv[2] || 'http://localhost:4000/api/health';
const limitSec = Number(process.argv[3] || 60);
const started = Date.now();

async function up() {
  try { const res = await fetch(url); return res.ok; } catch { return false; }
}

process.stdout.write(`Waiting for the backend at ${url} `);
while (!(await up())) {
  if ((Date.now() - started) / 1000 > limitSec) {
    console.log(`\nThe backend did not start within ${limitSec}s. Look at the [api] lines above for the error`
      + ' (for example "EADDRINUSE: address already in use :::4000" means an old server is still running). Starting the website anyway.');
    process.exit(0);
  }
  process.stdout.write('.');
  await new Promise((r) => setTimeout(r, 500));
}
console.log(` ready after ${((Date.now() - started) / 1000).toFixed(1)}s`);
