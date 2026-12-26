// Built-in load engine, run as its own process: node engine.js <config.json>
// Prints one JSON line per second ({type:'tick'}) and a final {type:'done'} line.
import { readFile } from 'node:fs/promises';
import { summarize, timelineFrom, vusAt } from './stats.js';

const cfg = JSON.parse(await readFile(process.argv[2], 'utf8'));
const totalSec = cfg.stages.reduce((s, st) => s + st.durationSec, 0);
const started = performance.now();
const elapsed = () => (performance.now() - started) / 1000;
const buckets = [];
const latencies = [];
const MAX_SAMPLES = 200_000;
let total = 0; let failed = 0; let bytes = 0; let maxVus = 0; let seen = 0;
const statusCodes = {};
const headers = Object.fromEntries((cfg.headers || []).filter((h) => h.key).map((h) => [h.key, h.value]));
const body = ['GET', 'HEAD'].includes(cfg.method) ? undefined : cfg.body || undefined;
let active = 0;

async function hit() {
  const t0 = performance.now();
  let status = 0;
  try {
    const res = await fetch(cfg.url, { method: cfg.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(cfg.timeoutMs || 10_000) });
    bytes += (await res.arrayBuffer()).byteLength;
    status = res.status;
  } catch { status = 0; }
  const ms = performance.now() - t0;
  const sec = Math.min(Math.floor(elapsed()), totalSec - 1);
  const b = (buckets[sec] ||= { requests: 0, errors: 0, lat: [], vus: 0 });
  b.requests += 1; total += 1; seen += 1;
  statusCodes[status] = (statusCodes[status] || 0) + 1;
  const ok = status > 0 && status < 400;
  if (!ok) { b.errors += 1; failed += 1; }
  b.lat.push(ms);
  // Reservoir sampling keeps memory bounded on very long or very fast tests.
  if (latencies.length < MAX_SAMPLES) latencies.push(ms); else { const j = Math.floor(Math.random() * seen); if (j < MAX_SAMPLES) latencies[j] = ms; }
}

async function vu(id) {
  active += 1;
  try {
    while (elapsed() < totalSec && id < vusAt(cfg.stages, elapsed())) {
      await hit();
      if (cfg.thinkTimeMs) await new Promise((r) => setTimeout(r, cfg.thinkTimeMs));
    }
  } finally { active -= 1; }
}

const vus = new Map();
let lastTick = -1;
while (elapsed() < totalSec) {
  const want = vusAt(cfg.stages, elapsed());
  for (let id = 0; id < want; id += 1) if (!vus.has(id)) vus.set(id, vu(id).finally(() => vus.delete(id)));
  maxVus = Math.max(maxVus, active);
  const sec = Math.floor(elapsed());
  const b = (buckets[Math.min(sec, totalSec - 1)] ||= { requests: 0, errors: 0, lat: [], vus: 0 });
  b.vus = Math.max(b.vus, active);
  if (sec > lastTick && sec > 0) {
    lastTick = sec;
    const row = timelineFrom([buckets[sec - 1]])[0];
    process.stdout.write(`${JSON.stringify({ type: 'tick', ...row, second: sec - 1 })}\n`);
  }
  await new Promise((r) => setTimeout(r, 100));
}
await Promise.all(vus.values());
const durationSec = elapsed();
process.stdout.write(`${JSON.stringify({ type: 'done', summary: summarize({ latencies, total, failed, bytes, durationSec, maxVus, statusCodes }), timeline: timelineFrom(Array.from({ length: totalSec }, (_, i) => buckets[i])) })}\n`);
