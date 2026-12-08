import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from './app.js';

test('API serves cleaned usage, filters services, validates filters, and exposes issues', async () => {
  const row = { date: '2026-10-01', service: 'search', region: 'ap-southeast-1', requests: 100, errors: 1, p95_ms: 200, cost_usd: -2 };
  const server = createApp([row, row]).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const usage = await (await fetch(base + '/api/usage')).json();
    assert.equal(usage.records.length, 1);
    assert.deepEqual(usage.meta, { count: 1, from: row.date, to: row.date });
    const empty = await (await fetch(base + '/api/usage?service=auth-api')).json();
    assert.equal(empty.records.length, 0);
    assert.deepEqual(empty.meta, { count: 0, from: null, to: null });
    const invalid = await fetch(base + '/api/usage?service=nonsense');
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'Choose a known service from /api/services.' });
    assert.equal((await fetch(base + '/api/usage?service=search&service=auth-api')).status, 400);
    assert.equal((await (await fetch(base + '/api/services')).json()).length, 8);
    assert.deepEqual((await (await fetch(base + '/api/issues')).json()).issues.map((i: { code: string }) => i.code), ['negative-cost', 'duplicate']);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('summary filtering retains the global anchor and rejects invalid filters', async () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 1000, errors: i < 7 ? 1 : 20, p95_ms: 100, cost_usd: 1,
  }));
  const server = createApp([...rows, { ...rows[0], service: 'auth-api' }]).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api/summary`;
  try {
    const filtered = await (await fetch(base + '?service=auth-api')).json();
    assert.equal(filtered.windows.current.to, '2026-10-14');
    assert.equal(filtered.services.length, 1);
    assert.equal(filtered.services[0].service, 'auth-api');
    assert.equal(filtered.services[0].errorComparable, false);
    const search = await (await fetch(base + '?service=search')).json();
    assert.equal(search.services[0].errorUp, true);
    assert.equal((await fetch(base + '?service=nonsense')).status, 400);
    assert.equal((await fetch(base + '?service=search&service=auth-api')).status, 400);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('exclusion sizes validate requests independently while preserving signed cost', async () => {
  const row = { date: '2026-10-01', service: 'search', region: 'region', requests: 100, errors: 1, p95_ms: 100, cost_usd: -2 };
  const input = [0.5, -10, Number.MAX_SAFE_INTEGER + 1].map(requests => ({ ...row, requests }));
  input.push({ ...row, date: 'invalid', requests: 100 });
  const server = createApp(input).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    const result = await (await fetch(`http://127.0.0.1:${address.port}/api/issues`)).json();
    assert.deepEqual(result.exclusions.map((r: { requests: number | null }) => r.requests), [null, null, null, 100]);
    assert.ok(result.exclusions.every((r: { cost: number }) => r.cost === -2));
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
