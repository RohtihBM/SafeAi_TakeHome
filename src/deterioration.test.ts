import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanUsage, type CleanRecord } from './cleanUsage.js';
import { deterioration } from './deterioration.js';

function fixture(): CleanRecord[] {
  return Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'example',
    region: 'region', requests: 1000, errors: 1, p95_ms: 100, cost_usd: 1, sourceRow: i + 1,
  }));
}
test('search is flagged for deteriorating errors and daily latency', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const report = deterioration(cleanUsage(raw).records);
  assert.deepEqual(report.windows?.current, { from: '2026-10-24', to: '2026-10-30' });
  const search = report.services.find(s => s.service === 'search')!;
  assert.equal(search.errorUp, true);
  assert.equal(search.latencyUp, true);
  assert.equal(search.flagged, true);
  assert.equal(report.services.find(s => s.service === 'auth-api')!.flagged, false);
  assert.equal(report.services.find(s => s.service === 'web-gateway')!.errorComparable, false);
});
test('stable data, empty data, gaps, and missing latency are handled explicitly', () => {
  assert.equal(deterioration([]).windows, null);
  assert.equal(deterioration(fixture()).services[0].flagged, false);
  const rows = fixture().slice(1).map(r => ({ ...r, p95_ms: null }));
  const service = deterioration(rows).services[0];
  assert.equal(service.errorComparable, false);
  assert.equal(service.latencyComparable, false);
  assert.equal(service.flagged, false);
});
test('weighted error rates support zero baselines without dividing by zero', () => {
  const rows = fixture().map((r, i) => ({ ...r, requests: i < 7 ? 1000 : 100, errors: i < 7 ? 0 : 2 }));
  const report = deterioration(rows).services[0];
  assert.equal(report.previous.errorRate, 0);
  assert.equal(report.current.errorRate, 0.02);
  assert.equal(report.errorUp, true);
  const zero = deterioration(rows.map(r => ({ ...r, requests: 0, errors: 0 }))).services[0];
  assert.equal(zero.errorComparable, false);
});

test('unequal daily traffic is weighted by requests', () => {
  const rows = fixture().map((r, i) => ({ ...r, requests: i === 13 ? 10000 : 100, errors: i === 13 ? 10 : 1 }));
  assert.equal(deterioration(rows).services[0].current.errorRate, 16 / 10600);
});
