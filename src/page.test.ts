import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { cleanUsage } from './cleanUsage.js';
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
  listeners = new Map<string, () => void>();
  addEventListener(event: string, listener: () => void) { this.listeners.set(event, listener); }
  attributes = new Map<string, string>();
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key) ?? null; }
}
async function render(records: CleanRecord[], selected = '', issues: unknown = { issues: [], unresolvedRecords: [], exclusions: [] }) {
  const elements = new Map<string, Element>();
  const get = (id: string) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id)!;
  };
  get('service').value = selected;
  const responses: Record<string, unknown> = {
    '/api/usage': { meta: { count: records.length, from: records[0]?.date ?? null, to: records.at(-1)?.date ?? null }, records },
    '/api/summary': deterioration(records),
    '/api/issues': issues,
    '/api/services': [...new Set(records.map(r => r.service).concat('search'))],
  };
  vm.runInNewContext(await readFile(new URL('../public/app.js', import.meta.url), 'utf8'), {
    document: { getElementById: get, createElement: () => new Element(), createElementNS: () => new Element() },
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
  assert.equal(get('services').children[0].children[4].children[0].textContent, 'Unavailable');
});
test('zero-cost observations stay zero and zero requests have an accurate explanation', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 0, errors: 0, p95_ms: 100, cost_usd: 0, sourceRow: i + 1,
  }));
  const get = await render(rows);
  assert.equal(get('cost').textContent, '$0.00');
  const messages = get('comparison-issues').children.map(c => c.textContent).join(' ');
  assert.match(messages, /window has no requests/);
  assert.doesNotMatch(messages, /Missing dates|Missing latency/);
});

test('weekly search cards, multipliers, chart emphasis and status replace full-period metrics', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const get = await render(cleanUsage(raw).records, 'search');
  assert.equal(get('rate').textContent, '2.70%');
  assert.match(get('failures').textContent, /0.84%.*2.70%.*3.2x/);
  assert.match(get('cost-warning').textContent, /outside this 7-day total/);
  assert.match(get('error-chart-title').textContent, /search error rate rose 3.2x/);
  assert.match(get('period').textContent, /Oct.*2026.*Data as of Oct 30/);
  const svg = get('error-chart').children[0];
  assert.equal(svg.children.filter(n => n.attributes.get('stroke') === '#bd3535').length, 1);
  assert.equal(get('services').children[0].children[1].children[0].textContent, 'Deteriorating');
});

test('all-service table puts deterioration first and chart paths preserve gateway gaps', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const get = await render(cleanUsage(raw).records);
  assert.equal(get('services').children[0].children[0].children[0].textContent, 'search');
  const paths = get('error-chart').children[0].children.filter(n => n.attributes.has('d'));
  assert.equal(paths.length, 8);
  assert.ok(paths.some(p => (p.attributes.get('d')!.match(/ M /g) ?? []).length === 2));
  assert.doesNotMatch(get('alerts').children.map(n => n.textContent).join(' '), /Missing dates/);
  assert.match(get('comparison-issues').children.map(n => n.textContent).join(' '), /web-gateway.*Missing dates/);
});

test('signed weekly cost changes use dollars when a multiplier would mislead', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 100, errors: 1, p95_ms: 100, cost_usd: i < 7 ? -10 : 10, sourceRow: i + 1,
  }));
  const get = await render(rows, 'search');
  assert.equal(get('unit-cost').textContent, '-$70.00 → $70.00 (+$140.00 change) total');
});

test('partial weeks compare costs and requests by observed-day averages', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'web-gateway',
    region: 'region', requests: 100, errors: 1, p95_ms: 100, cost_usd: 10, sourceRow: i + 1,
  })).filter((_, i) => i !== 0);
  const get = await render(rows, 'web-gateway');
  assert.equal(get('cost').textContent, '$70.00');
  assert.equal(get('unit-cost').textContent, '$10.00 → $10.00 (1.0x) per observed day');
  assert.equal(get('request-change').textContent, 'Requests · 100 → 100 (1.0x) per observed day');
});

test('selected issues retain global unresolved rows and allow showing other services', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const result = cleanUsage(raw);
  const get = await render(result.records, 'search', {
    ...result,
    exclusions: [{ sourceRow: 152, service: 'Payments-API', reason: 'unresolved-service', requests: 588035, cost: 147.03 }],
  });
  const issueText = () => get('issues').children.map(row => row.children.map(cell => cell.textContent).join(' ')).join(' ');
  assert.match(issueText(), /negative-cost/);
  assert.match(issueText(), /unresolved-service/);
  assert.doesNotMatch(issueText(), /missing-latency|duplicate|out-of-order/);
  assert.equal(get('show-all-issues').textContent, '4 more in other services, show all');
  assert.match(get('exclusions').children[0].textContent, /588,035 requests, \$147.03/);
  assert.equal(get('exclusions').children[0].attributes.get('href'), '#data-issues');
  get('show-all-issues').listeners.get('click')!();
  assert.match(issueText(), /missing-latency/);
  assert.equal(get('show-all-issues').hidden, true);
});

test('invalid exclusion request sizes are visibly unavailable', async () => {
  const get = await render([], '', {
    issues: [], unresolvedRecords: [],
    exclusions: [{ sourceRow: 1, service: 'search', reason: 'invalid', requests: null, cost: -2 }],
  });
  assert.match(get('exclusions').children[0].textContent, /unavailable requests, -\$2.00/);
});
