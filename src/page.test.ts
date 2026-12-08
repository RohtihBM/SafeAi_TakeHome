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
    Intl, Date, setTimeout: () => 0, clearTimeout: () => {},
    navigator: { clipboard: { writeText: async (value: string) => { get('clipboard').textContent = value; } } },
    fetch: async (path: string) => { get('fetch-count').value = String(Number(get('fetch-count').value || 0) + 1); return { ok: true, json: async () => responses[path] }; },
  });
  await new Promise(resolve => setImmediate(resolve));
  return get;
}
test('empty page shows unavailable cost and no comparison data', async () => {
  const get = await render([]);
  assert.equal(get('cost').textContent, 'Unavailable');
  assert.match(get('alerts').children[0].textContent, /No service problems found in the available data/);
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
  assert.match(messages, /one week has no requests/);
  assert.doesNotMatch(messages, /Missing dates|Missing latency/);
});

test('weekly search cards, multipliers, chart emphasis and status replace full-period metrics', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const get = await render(cleanUsage(raw).records, 'search');
  assert.equal(get('rate').textContent, '2.70%');
  assert.match(get('failures').textContent, /3.2x as likely to fail.*0.84% last week/);
  assert.match(get('cost-warning').textContent, /outside this week’s total/);
  assert.match(get('error-chart-title').textContent, /search: 3.2x as likely to fail/);
  assert.match(get('period').textContent, /Oct.*2026.*Data as of Oct 30/);
  const svg = get('error-chart').children[0];
  assert.equal(svg.children.filter(n => n.attributes.get('stroke') === '#bd3535').length, 1);
  assert.equal(get('services').children[0].children[1].children[0].textContent, 'Failing more');
});

test('all-service table puts deterioration first and chart paths preserve gateway gaps', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const get = await render(cleanUsage(raw).records);
  assert.equal(get('services').children[0].children[0].children[0].textContent, 'search');
  const paths = get('error-chart').children[0].children.filter(n => n.attributes.has('d'));
  assert.equal(paths.length, 8);
  assert.ok(paths.some(p => (p.attributes.get('d')!.match(/ M /g) ?? []).length === 2));
  assert.doesNotMatch(get('alerts').children.map(n => n.textContent).join(' '), /Missing dates/);
  assert.match(get('comparison-issues').children.map(n => n.textContent).join(' '), /web-gateway.*Days recorded/);
});

test('signed weekly cost changes use dollars when a multiplier would mislead', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 100, errors: 1, p95_ms: 100, cost_usd: i < 7 ? -10 : 10, sourceRow: i + 1,
  }));
  const get = await render(rows, 'search');
  assert.equal(get('unit-cost').textContent, '$70.00 this week · +$140.00 in cost since last week · -$70.00 last week');
});

test('partial weeks compare costs and requests by observed-day averages', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'web-gateway',
    region: 'region', requests: 100, errors: 1, p95_ms: 100, cost_usd: 10, sourceRow: i + 1,
  })).filter((_, i) => i !== 0);
  const get = await render(rows, 'web-gateway');
  assert.equal(get('cost').textContent, '$70.00');
  assert.equal(get('unit-cost').textContent, '$10.00/day · Unchanged from last week · $10.00 last week · Per recorded day in both weeks');
  assert.equal(get('request-change').textContent, 'Request volume · 100/day · Unchanged from last week · 100 last week · Per recorded day in both weeks');
});

test('selected issues retain global unresolved rows and allow showing other services', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const result = cleanUsage(raw);
  const get = await render(result.records, 'search', {
    ...result,
    exclusions: [{ sourceRow: 152, service: 'Payments-API', reason: 'unresolved-service', requests: 588035, cost: 147.03 }],
  });
  const issueText = () => get('issues').children.map(row => row.children.map(cell => cell.textContent).join(' ')).join(' ');
  assert.match(issueText(), /Possible credit/);
  assert.match(issueText(), /Unknown service/);
  assert.doesNotMatch(issueText(), /Response time missing|Repeated row|Dates out of order/);
  assert.equal(get('show-all-issues').textContent, '4 more in other services, show all');
  assert.match(get('exclusions').children[0].textContent, /588,035 requests, \$147.03/);
  assert.equal(get('exclusions').children[0].attributes.get('href'), '#data-issues');
  get('show-all-issues').listeners.get('click')!();
  assert.match(issueText(), /Response time missing/);
  assert.equal(get('show-all-issues').hidden, true);
});

test('invalid exclusion request sizes are visibly unavailable', async () => {
  const get = await render([], '', {
    issues: [], unresolvedRecords: [],
    exclusions: [{ sourceRow: 1, service: 'search', reason: 'invalid', requests: null, cost: -2 }],
  });
  assert.match(get('exclusions').children[0].textContent, /unavailable requests, -\$2.00/);
});

test('demo actions keep tags across filters, make no requests, and support review and copying', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const result = cleanUsage(raw);
  const get = await render(result.records, '', result);
  const alert = get('alerts').children[0];
  const actions = alert.children[3];
  actions.children[1].listeners.get('click')!();
  assert.equal(get('toast').textContent, 'Demo only: would create a ticket for search');
  assert.match(alert.children[4].textContent, /Ticket created/);
  actions.children[0].listeners.get('click')!();
  assert.match(alert.children[4].textContent, /Escalated/);
  actions.children[2].listeners.get('click')!();
  assert.match(alert.children[4].textContent, /Snoozed for today/);
  assert.equal(get('fetch-count').value, '4');
  get('service').value = 'auth-api';
  get('service').listeners.get('change')!();
  assert.equal(get('attention-title').textContent, 'auth-api is healthy');
  get('service').value = '';
  get('service').listeners.get('change')!();
  assert.match(get('alerts').children[0].children[4].textContent, /Ticket created/);
  await get('copy-summary').listeners.get('click')!();
  assert.match(get('clipboard').textContent, /Service health, Oct 30/);
  assert.match(get('clipboard').textContent, /search: 3.2x as likely to fail.*3.2x slower/);
  assert.match(get('clipboard').textContent, /6 services healthy. 1 service needs more data/);
  assert.match(get('clipboard').textContent, /1 repeated row removed/);
  get('review-page').listeners.get('click')!();
  assert.equal(get('review-page').disabled, true);
  assert.equal(get('review-state').textContent, 'Reviewed this session');
  assert.equal(get('fetch-count').value, '4');
});

test('failure wording compares likelihood rather than counts when traffic changes', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: i < 7 ? 100 : 1000, errors: i < 7 ? 1 : 10,
    p95_ms: 100, cost_usd: 10, sourceRow: i + 1,
  }));
  const get = await render(rows, 'search');
  assert.equal(get('rate').textContent, '1.00%');
  assert.equal(get('failures').textContent, 'Unchanged from last week · 1.00% last week');
  await get('copy-summary').listeners.get('click')!();
  assert.match(get('clipboard').textContent, /0 services need attention/);
  assert.match(get('clipboard').textContent, /1 service healthy/);
  assert.match(get('clipboard').textContent, /no action needed/);
  assert.doesNotMatch(get('clipboard').textContent, /check missing data|as many requests failing/);
});

test('all table numbers and card totals agree with cleaned source measurements', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const records = cleanUsage(raw).records;
  const get = await render(records);
  const current = records.filter(r => r.date >= '2026-10-24');
  const currency = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
  const rate = (rows: CleanRecord[]) => (100 * rows.reduce((s, r) => s + r.errors, 0) / rows.reduce((s, r) => s + r.requests, 0)).toFixed(2) + '%';
  assert.equal(get('cost').textContent, currency(current.reduce((s, r) => s + r.cost_usd, 0)));
  assert.equal(get('rate').textContent, rate(current));
  for (const row of get('services').children) {
    const name = row.children[0].children[0].textContent;
    const rows = current.filter(r => r.service === name);
    assert.equal(row.children[2].children[0].textContent, rate(rows));
    const times = rows.flatMap(r => r.p95_ms === null ? [] : [r.p95_ms]);
    const time = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(times.reduce((s, n) => s + n, 0) / times.length) + ' ms';
    assert.equal(row.children[3].children[0].textContent, time);
    assert.equal(row.children[4].children[0].textContent, currency(rows.reduce((s, r) => s + r.cost_usd, 0)));
  }
});

test('complete unchanged service data opens with the healthy state', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 100, errors: 1, p95_ms: 100, cost_usd: 10, sourceRow: i + 1,
  }));
  const get = await render(rows);
  assert.equal(get('attention-title').textContent, 'All services healthy');
  assert.match(get('alerts').children[0].textContent, /No action needed/);
});

test('falling failure likelihood stays distinct from rising failed-request counts', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: i < 7 ? 100 : 1000, errors: i < 7 ? 2 : 10,
    p95_ms: 100, cost_usd: 10, sourceRow: i + 1,
  }));
  const get = await render(rows, 'search');
  assert.match(get('failures').textContent, /50.0% lower chance of a request failing/);
  assert.doesNotMatch(get('failures').textContent, /fewer requests failing/);
});

test('response charts explain missing dates for auth, media and unresolved gateway rows', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const cleaned = cleanUsage(raw);
  for (const [service, day, reason] of [
    ['auth-api', 'Oct 15', 'response time not recorded'],
    ['media-resize', 'Oct 5', 'response time not recorded'],
    ['web-gateway', 'Oct 19', 'likely matching row unresolved and excluded'],
  ]) {
    const get = await render(cleaned.records, service, cleaned);
    const svg = get('p95-chart').children[0];
    const bands = svg.children.filter(n => n.attributes.get('class') === 'missing-band');
    assert.equal(bands.length, 1);
    assert.match(bands[0].children[0].textContent, new RegExp(day + '.*' + service + '.*' + reason));
    assert.ok(svg.children.some(n => n.textContent === 'No data'));
    assert.equal(svg.children.filter(n => n.attributes.get('class') === 'gap-bridge').length, 1);
    assert.equal(svg.children.filter(n => n.attributes.has('cx')).length, 29);
    assert.match(get('p95-chart-note').textContent, new RegExp('1 day missing.*' + day + '.*' + reason));
    assert.equal(get('p95-chart-note').hidden, false);
    assert.ok(svg.children.some(n => n.attributes.get('class') === 'axis-unit' && n.textContent === 'ms'));
    for (const date of ['Oct 1', 'Oct 6', 'Oct 11', 'Oct 16', 'Oct 21', 'Oct 26', 'Oct 30']) {
      assert.ok(svg.children.some(n => n.textContent === date));
    }
    assert.equal(get('error-chart-note').hidden, service !== 'web-gateway');
  }
});

test('bridges only span interior gaps and never add missing-day points', async () => {
  const rows: CleanRecord[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`, service: 'search',
    region: 'region', requests: 100, errors: 1, p95_ms: [0, 5, 6, 13].includes(i) ? null : 100,
    cost_usd: 10, sourceRow: i + 1,
  }));
  const get = await render(rows, 'search');
  const svg = get('p95-chart').children[0];
  const bridges = svg.children.filter(n => n.attributes.get('class') === 'gap-bridge');
  assert.equal(bridges.length, 1);
  assert.equal(bridges[0].attributes.get('y1'), bridges[0].attributes.get('y2'));
  assert.equal(svg.children.filter(n => n.attributes.has('cx')).length, 10);
  const bands = svg.children.filter(n => n.attributes.get('class') === 'missing-band');
  assert.equal(bands.length, 4);
  const labels = svg.children.filter(n => n.textContent === 'No data');
  assert.equal(labels.length, 3);
  assert.ok(Math.max(...bands.map(b => svg.children.indexOf(b))) < Math.min(...labels.map(l => svg.children.indexOf(l))));
  assert.equal(get('error-chart-note').hidden, true);
});
