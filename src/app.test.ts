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
