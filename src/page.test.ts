import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { deterioration } from './deterioration.js';
import type { CleanRecord } from './cleanUsage.js';

class Element {
  textContent = '';
  value = '';
  hidden = false;
  disabled = false;
  className = '';
  children: Element[] = [];
  append(child: Element) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  addEventListener() {}
}
async function render(records: CleanRecord[]) {
  const elements = new Map<string, Element>();
  const get = (id: string) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id)!;
  };
  const responses: Record<string, unknown> = {
    '/api/usage': { meta: { count: records.length, from: records[0]?.date ?? null, to: records.at(-1)?.date ?? null }, records },
    '/api/summary': deterioration(records),
    '/api/issues': { issues: [], unresolvedRecords: [] },
    '/api/services': ['search'],
  };
  vm.runInNewContext(await readFile(new URL('../public/app.js', import.meta.url), 'utf8'), {
    document: { getElementById: get, createElement: () => new Element() },
    Intl, Date,
    fetch: async (path: string) => ({ ok: true, json: async () => responses[path] }),
  });
  await new Promise(resolve => setImmediate(resolve));
  return get;
}
test('empty page shows unavailable cost and no comparison data', async () => {
  const get = await render([]);
  assert.equal(get('cost').textContent, 'Unavailable');
  assert.match(get('alerts').children[0].textContent, /No comparison data available/);
  assert.equal(get('services').children[0].children[3].textContent, 'Unavailable');
});
test('zero-cost observations stay zero and zero requests have an accurate explanation', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 0, errors: 0, p95_ms: 100, cost_usd: 0, sourceRow: i + 1,
  }));
  const get = await render(rows);
  assert.equal(get('cost').textContent, '$0.00');
  const messages = get('alerts').children.map(c => c.textContent).join(' ');
  assert.match(messages, /window has no requests/);
  assert.doesNotMatch(messages, /Missing dates|Missing latency/);
});
