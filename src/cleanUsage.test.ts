import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { cleanUsage, services, type UsageRecord, type CleanResult } from './cleanUsage.js';

const row: UsageRecord = {
  date: '2026-10-01', service: 'search', region: 'ap-southeast-1',
  requests: 100, errors: 1, p95_ms: 200, cost_usd: 2,
};

test('unknown names get a hint only when one known service is missing', () => {
  const known = [...services].filter(s => s !== 'ledger').map(service => ({ ...row, service }));
  const result = cleanUsage([...known, { ...row, service: 'mystery' }]);
  assert.match(result.issues[0].message, /Probably ledger/);
  assert.doesNotMatch(cleanUsage([{ ...row, service: 'mystery' }]).issues[0].message, /Probably/);
  assert.doesNotMatch(cleanUsage([...known, { ...row, service: 'ledger' }, { ...row, service: 'mystery' }]).issues[0].message, /Probably/);
});

test('exact duplicates and conflicting measurements exclude later rows', () => {
  const result = cleanUsage([row, { ...row }, { ...row, errors: 2 }]);
  assert.equal(result.records.length, 1);
  assert.deepEqual(result.issues.map(i => i.code), ['duplicate', 'conflict']);
  assert.deepEqual(result.issues.map(i => i.sourceRow), [2, 3]);
});

test('invalid dates and measurements are excluded with source references', () => {
  const invalid = [
    null, { ...row, date: '2026-02-30' }, { ...row, date: '2026-1-01' },
    { ...row, requests: Infinity }, { ...row, errors: NaN },
    { ...row, cost_usd: -Infinity }, { ...row, p95_ms: Infinity },
    { ...row, requests: -1 }, { ...row, errors: -1 }, { ...row, errors: 101 },
  ];
  const result = cleanUsage(invalid);
  assert.equal(result.records.length, 0);
  assert.equal(result.issues.length, invalid.length);
  assert.ok(result.issues.every(i => i.code === 'invalid'));
});

test('out-of-order rows are reported and sorted without mutating input', () => {
  const input = [{ ...row, date: '2026-10-02' }, row];
  const before = JSON.stringify(input);
  const result: CleanResult = cleanUsage(input);
  assert.equal(result.issues[0].code, 'out-of-order');
  assert.equal(result.issues[0].sourceRow, 2);
  assert.equal(result.records[0].date, '2026-10-01');
  assert.equal(JSON.stringify(input), before);
});

test('source data retains signed cost, missing latency, and unresolved gateway gap', async () => {
  const input = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const result = cleanUsage(input);
  assert.equal(result.records.length, 239);
  assert.equal(result.unresolvedRecords[0].sourceRow, 152);
  assert.match(result.issues.find(i => i.sourceRow === 152)!.message, /Probably web-gateway/);
  assert.equal(result.records.find(r => r.sourceRow === 67)!.cost_usd, -130.28);
  assert.equal(result.records.find(r => r.sourceRow === 38)!.p95_ms, null);
  assert.equal(result.records.filter(r => r.date === '2026-10-19' && r.service === 'web-gateway').length, 0);
  assert.ok(result.issues.some(i => i.code === 'out-of-order' && i.sourceRow === 204));
});

test('invalid issues explain the failed field and reject imprecise event counts', () => {
  for (const field of ['requests', 'errors'] as const) {
    for (const value of [0.5, Number.MAX_SAFE_INTEGER + 1]) {
      const result = cleanUsage([{ ...row, [field]: value }]);
      assert.equal(result.records.length, 0);
      assert.match(result.issues[0].message, new RegExp(field + ' must be a nonnegative safe integer'));
    }
  }
  assert.match(cleanUsage([{ ...row, date: '2026-02-30' }]).issues[0].message, /valid calendar date/);
  assert.match(cleanUsage([{ ...row, errors: 101 }]).issues[0].message, /Errors cannot exceed requests/);
  assert.match(cleanUsage([{ ...row, cost_usd: NaN }]).issues[0].message, /Cost must be a finite number/);
});

test('issues on unresolved records describe preserved values without claiming inclusion', () => {
  const result = cleanUsage([{ ...row, service: 'unknown', p95_ms: null, cost_usd: -2 }]);
  assert.equal(result.records.length, 0);
  assert.equal(result.unresolvedRecords.length, 1);
  assert.deepEqual(result.issues.map(i => i.code), ['missing-latency', 'negative-cost', 'unresolved-service']);
  assert.ok(result.issues.slice(0, 2).every(i => i.message.includes('Only resolved services enter calculations.')));
});
