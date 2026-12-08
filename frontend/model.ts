import type { CleanRecord, DataIssue } from '../src/cleanUsage';
import type { deterioration } from '../src/deterioration';

export type Metric = 'error' | 'latency' | 'cost';
export type Report = ReturnType<typeof deterioration>;
export type Service = Report['services'][number];
export interface Dataset {
  usage: { meta: { count: number; from: string | null; to: string | null }; records: CleanRecord[] };
  report: Report;
  services: string[];
  issues: {
    issues: DataIssue[];
    unresolvedRecords: CleanRecord[];
    exclusions: { sourceRow: number; service: string; reason: string; requests: number | null; cost: number | null }[];
  };
}
export const metricNames: Record<Metric, string> = { error: 'Error rate', latency: 'Latency (p95)', cost: 'Cost' };
export const number = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
export const money = (value: number | null) => value === null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
export const percent = (value: number | null) => value === null ? '—' : (value * 100).toFixed(2) + '%';
export const ms = (value: number | null) => value === null ? '—' : number(value) + ' ms';
export const shortDate = (date: string) => Number.isFinite(Date.parse(date)) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date)) : 'Invalid date';
export const formatValue = (metric: Metric, value: number | null) => metric === 'error' ? percent(value) : metric === 'latency' ? ms(value) : money(value);
export function dates(from: string | null, to: string | null) {
  const result: string[] = [];
  if (from && to) for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) result.push(new Date(t).toISOString().slice(0, 10));
  return result;
}
export function comparison(service: Service, metric: Metric) {
  const { current, previous } = service;
  const daily = metric === 'cost' && (current.days < 7 || previous.days < 7);
  const before = metric === 'error' ? previous.errorRate : metric === 'latency' ? previous.meanDailyP95 : daily ? previous.meanDailyCost : previous.cost;
  const after = metric === 'error' ? current.errorRate : metric === 'latency' ? current.meanDailyP95 : daily ? current.meanDailyCost : current.cost;
  const valid = metric === 'error' ? service.errorComparable : metric === 'latency' ? service.latencyComparable : current.days > 0 && previous.days > 0;
  const ratio = valid && before !== null && after !== null && before > 0 ? after / before - 1 : valid && before === 0 && after === 0 ? 0 : null;
  return { before, after, ratio, daily, valid };
}
export function deltaLabel(before: number | null, after: number | null, valid = true, metric: Metric = 'error') {
  if (!valid || before === null || after === null) return 'No comparison';
  if (before === after) return 'No change';
  if (before <= 0) return metric === 'cost' ? (after - before >= 0 ? '+' : '') + money(after - before) : 'Up from zero';
  const change = (after / before - 1) * 100;
  return (change > 0 ? '+' : '−') + (Math.abs(change) < 0.1 ? '<0.1' : Math.abs(change).toFixed(1)) + '%';
}
export function ratioLabel(before: number | null, after: number | null, word: string) {
  if (before === null || after === null) return 'Missing data';
  return before > 0 ? (after / before).toFixed(1) + 'x ' + word : 'Up from zero · ' + word;
}
export function sortedServices(data: Dataset, metric: Metric) {
  return data.report.services.map(service => {
    const c = comparison(service, metric);
    const rank = c.valid && c.before === 0 && c.after !== null && c.after > 0 ? Infinity : c.ratio ?? -Infinity;
    return { service, ...c, rank };
  }).sort((a, b) => b.rank - a.rank || a.service.service.localeCompare(b.service.service));
}
export function dailyValue(row: CleanRecord | undefined, metric: Metric) {
  if (!row) return null;
  return metric === 'error' ? row.requests > 0 ? row.errors / row.requests : null : metric === 'latency' ? row.p95_ms : row.cost_usd;
}
export function missingReason(data: Dataset, service: string, date: string, metric: Metric) {
  const row = data.usage.records.find(r => r.service === service && r.date === date);
  if (row) return metric === 'latency' ? service + ' · Response time missing' : service + ' · No requests';
  const absent = data.services.filter(s => !data.usage.records.some(r => r.service === s && r.date === date));
  const unresolved = data.issues.issues.some(i => i.date === date && i.code === 'unresolved-service');
  return service + (unresolved && absent.length === 1 ? ' · Row missing; likely unresolved match excluded' : ' · No record');
}
export function weeklyRows(data: Dataset, selected: string) {
  const window = data.report.windows?.current;
  return window ? data.usage.records.filter(r => (!selected || r.service === selected) && r.date >= window.from && r.date <= window.to) : [];
}
export function summary(data: Dataset) {
  const flagged = data.report.services.filter(s => s.flagged);
  const healthy = data.report.services.filter(s => !s.flagged && s.errorComparable && s.latencyComparable).length;
  const missing = data.services.length - flagged.length - healthy;
  const changes = flagged.map(s => s.service + ': ' + [
    s.errorUp ? ratioLabel(s.previous.errorRate, s.current.errorRate, 'error rate') : '',
    s.latencyUp ? ratioLabel(s.previous.meanDailyP95, s.current.meanDailyP95, 'slower') : '',
  ].filter(Boolean).join(', '));
  const notes = ['duplicate', 'unresolved-service', 'negative-cost', 'missing-latency', 'invalid', 'conflict'].flatMap(code => {
    const count = data.issues.issues.filter(i => i.code === code).length;
    const label: Record<string, string> = { duplicate: 'duplicate removed', 'unresolved-service': 'unresolved row excluded', 'negative-cost': 'credit to check', 'missing-latency': 'response time missing', invalid: 'invalid row excluded', conflict: 'conflict excluded' };
    return count ? [count + ' ' + label[code]] : [];
  });
  return ['Service health, ' + (data.usage.meta.to ? shortDate(data.usage.meta.to) : 'no data') + '.',
    ...changes, healthy + ' healthy' + (missing ? ', ' + missing + ' missing data' : '') + '.',
    'Action: ' + (flagged.length ? 'owner review.' : missing ? 'check missing data.' : 'none.'),
    notes.length ? 'Data notes: ' + notes.join(', ') + '.' : ''].filter(Boolean).join(' ');
}
