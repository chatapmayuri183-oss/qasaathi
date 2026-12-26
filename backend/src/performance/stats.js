// Shared statistics for both engines (built-in and k6).
export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}
const round = (n) => Math.round(n * 10) / 10;

/** Per-second buckets → timeline rows: { second, requests, errors, avgMs, p95Ms, vus } */
export function timelineFrom(buckets) {
  return buckets.map((b, second) => {
    const lat = (b?.lat || []).slice().sort((x, y) => x - y);
    return { second, requests: b?.requests || 0, errors: b?.errors || 0, avgMs: lat.length ? round(lat.reduce((s, v) => s + v, 0) / lat.length) : 0, p95Ms: round(percentile(lat, 95)), vus: b?.vus || 0 };
  });
}

export function summarize({ latencies, total, failed, bytes, durationSec, maxVus, statusCodes }) {
  const sorted = latencies.slice().sort((a, b) => a - b);
  return {
    totalRequests: total, failedRequests: failed, errorRatePct: total ? round((failed / total) * 100) : 0,
    rps: durationSec ? round(total / durationSec) : 0, durationSec: round(durationSec), maxVus,
    avgMs: sorted.length ? round(sorted.reduce((s, v) => s + v, 0) / sorted.length) : 0,
    minMs: round(sorted[0] || 0), medMs: round(percentile(sorted, 50)), p90Ms: round(percentile(sorted, 90)),
    p95Ms: round(percentile(sorted, 95)), p99Ms: round(percentile(sorted, 99)), maxMs: round(sorted.at(-1) || 0),
    dataReceivedBytes: bytes, throughputKBps: durationSec ? round(bytes / 1024 / durationSec) : 0, statusCodes,
  };
}

export function evaluate(summary, thresholds = {}) {
  const checks = [];
  if (thresholds.p95Ms) checks.push({ name: 'p95 response time', limit: `< ${thresholds.p95Ms} ms`, actual: `${summary.p95Ms} ms`, passed: summary.p95Ms < thresholds.p95Ms });
  if (thresholds.errorRatePct !== undefined && thresholds.errorRatePct !== null) {
    checks.push({ name: 'Error rate', limit: `< ${thresholds.errorRatePct}%`, actual: `${summary.errorRatePct}%`, passed: summary.errorRatePct < thresholds.errorRatePct || (thresholds.errorRatePct === 0 && summary.errorRatePct === 0) });
  }
  if (thresholds.minRps) checks.push({ name: 'Throughput', limit: `≥ ${thresholds.minRps} req/s`, actual: `${summary.rps} req/s`, passed: summary.rps >= thresholds.minRps });
  return { checks, passed: checks.every((c) => c.passed) };
}

/** Desired virtual users at time t (seconds), ramping linearly inside each stage. */
export function vusAt(stages, t) {
  let start = 0;
  let from = 0;
  for (const s of stages) {
    if (t < start + s.durationSec) return Math.round(from + ((s.target - from) * (t - start)) / s.durationSec);
    start += s.durationSec;
    from = s.target;
  }
  return 0;
}
