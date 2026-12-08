import type { CleanRecord } from './cleanUsage.js';

const dayMs = 86_400_000;
export const thresholds = { errorRelative: 0.5, errorPoints: 0.002, latencyRelative: 0.5, latencyMs: 100 };

function windowStats(records: readonly CleanRecord[]) {
  const requests = records.reduce((sum, r) => sum + r.requests, 0);
  const errors = records.reduce((sum, r) => sum + r.errors, 0);
  const days = new Set(records.map(r => r.date)).size;
  const cost = records.reduce((sum, r) => sum + r.cost_usd, 0);
  const latency = records.flatMap(r => r.p95_ms === null ? [] : [r.p95_ms]);
  return {
    days, requests, cost,
    meanDailyRequests: days ? requests / days : null,
    meanDailyCost: days ? cost / days : null,
    errorRate: requests > 0 ? errors / requests : null,
    meanDailyP95: latency.length ? latency.reduce((sum, n) => sum + n, 0) / latency.length : null,
    latencyDays: latency.length,
  };
}

export function deterioration(records: readonly CleanRecord[], latestDate?: string) {
  const latest = latestDate ?? records.map(r => r.date).sort().at(-1);
  if (!latest) return { windows: null, thresholds, services: [] };
  const end = Date.parse(latest);
  const date = (offset: number) => new Date(end + offset * dayMs).toISOString().slice(0, 10);
  const windows = { current: { from: date(-6), to: latest }, previous: { from: date(-13), to: date(-7) } };
  const services = [...new Set(records.map(r => r.service))].sort().map(service => {
    const rows = records.filter(r => r.service === service);
    const current = windowStats(rows.filter(r => r.date >= windows.current.from && r.date <= windows.current.to));
    const previous = windowStats(rows.filter(r => r.date >= windows.previous.from && r.date <= windows.previous.to));
    const errorComparable = current.days === 7 && previous.days === 7 &&
      current.errorRate !== null && previous.errorRate !== null;
    const latencyComparable = current.latencyDays === 7 && previous.latencyDays === 7;
    const errorUp = errorComparable &&
      current.errorRate! - previous.errorRate! >= thresholds.errorPoints &&
      current.errorRate! >= previous.errorRate! * (1 + thresholds.errorRelative);
    const latencyUp = latencyComparable &&
      current.meanDailyP95! - previous.meanDailyP95! >= thresholds.latencyMs &&
      current.meanDailyP95! >= previous.meanDailyP95! * (1 + thresholds.latencyRelative);
    return { service, current, previous, errorComparable, latencyComparable, errorUp, latencyUp, flagged: errorUp || latencyUp };
  });
  return { windows, thresholds, services };
}
