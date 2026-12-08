const element = id => document.getElementById(id);
const number = value => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
const percent = value => value === null ? 'Unavailable' : (value * 100).toFixed(2) + '%';
const money = value => value === null ? 'Unavailable' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
const ms = value => value === null ? 'Unavailable' : number(value) + ' ms';
const text = (id, value) => { element(id).textContent = value; };
const shortDate = date => Number.isFinite(Date.parse(date)) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date)) : 'Invalid date';
function dateRange(from, to) {
  const formatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return formatter.formatRange(new Date(from), new Date(to));
}
function change(previous, current, format, comparable = true) {
  if (!comparable || previous === null || current === null) return 'Comparison unavailable';
  if (format === money && (previous <= 0 || current < 0)) {
    const delta = current - previous;
    return money(previous) + ' → ' + money(current) + ' (' + (delta >= 0 ? '+' : '') + money(delta) + ' change)';
  }
  const multiplier = previous === 0 ? (current === 0 ? '1.0x' : 'from zero') : (current / previous).toFixed(1) + 'x';
  return format(previous) + ' → ' + format(current) + ' (' + multiplier + ')';
}
function tableRow(parent, values) {
  const row = document.createElement('tr');
  for (const value of values) {
    const cell = document.createElement('td');
    if (typeof value === 'string' || typeof value === 'number') cell.textContent = value;
    else cell.append(value);
    row.append(cell);
  }
  parent.append(row);
}
function totals(rows) {
  const requests = rows.reduce((sum, r) => sum + r.requests, 0);
  const errors = rows.reduce((sum, r) => sum + r.errors, 0);
  return { errorRate: requests ? errors / requests : null, cost: rows.length ? rows.reduce((sum, r) => sum + r.cost_usd, 0) : null };
}
function dates(from, to) {
  if (!from || !to) return [];
  const result = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += 86400000) result.push(new Date(time).toISOString().slice(0, 10));
  return result;
}
function svgNode(tag, attributes = {}, content) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (content !== undefined) node.textContent = content;
  return node;
}
// Null values terminate a segment, preserving missing days and latency.
function chart(id, calendar, series, format, shadedFrom, compact = false) {
  const host = element(id);
  host.replaceChildren();
  const width = compact ? 300 : 960;
  const height = compact ? 55 : 260;
  const left = compact ? 2 : 95;
  const right = compact ? 2 : 130;
  const top = compact ? 4 : 18;
  const bottom = compact ? 4 : 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const values = series.flatMap(s => s.values.filter(v => v !== null));
  const max = Math.max(...values, 0) * 1.12 || 1;
  const min = Math.min(...values, 0) * 1.12;
  const x = i => left + (calendar.length > 1 ? i / (calendar.length - 1) : 0) * plotWidth;
  const y = v => top + plotHeight * (1 - (v - min) / (max - min));
  const svg = svgNode('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': host.getAttribute('aria-label') || (compact ? 'Daily trend over the comparison period' : 'Daily service trends. Missing data leaves gaps.') });
  const start = calendar.findIndex(d => d >= shadedFrom);
  if (start >= 0) svg.append(svgNode('rect', { x: x(start), y: top, width: width - right - x(start), height: plotHeight, fill: '#f1f3f5' }));
  if (!compact) {
    for (const value of [min, (max + min) / 2, max]) {
      svg.append(svgNode('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), stroke: '#e4e8ec' }));
      svg.append(svgNode('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' }, format(value)));
    }
    for (const index of [...new Set([0, Math.floor((calendar.length - 1) / 2), calendar.length - 1])]) {
      if (calendar[index]) svg.append(svgNode('text', { x: x(index), y: height - 10, 'text-anchor': 'middle' }, shortDate(calendar[index])));
    }
  }
  for (const s of series) {
    const color = s.flagged ? '#bd3535' : (compact ? '#526d84' : '#b3bac2');
    let path = '';
    let segment = false;
    s.values.forEach((value, i) => {
      if (value === null) { segment = false; return; }
      path += (segment ? ' L ' : ' M ') + x(i) + ' ' + y(value);
      segment = true;
      svg.append(svgNode('circle', { cx: x(i), cy: y(value), r: compact ? 0 : 1.5, fill: color }));
    });
    svg.append(svgNode('path', { d: path, fill: 'none', stroke: color, 'stroke-width': s.flagged ? 2 : 1.2 }));
    if (!compact && (s.flagged || series.length === 1)) {
      const last = s.values.findLastIndex(v => v !== null);
      if (last >= 0) svg.append(svgNode('text', { x: x(last) + 8, y: y(s.values[last]) + 4, class: 'endpoint', fill: color }, s.name));
    }
  }
  host.append(svg);
}
async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Could not load usage data. Refresh to retry.');
  return response.json();
}
async function start() {
  const [usage, report, issueData, services] = await Promise.all([get('/api/usage'), get('/api/summary'), get('/api/issues'), get('/api/services')]);
  const filter = element('service');
  for (const service of services) {
    const option = document.createElement('option');
    option.value = service;
    option.textContent = service;
    filter.append(option);
  }
  const calendar = dates(usage.meta.from, usage.meta.to);
  const windows = report.windows;
  const inWindow = (rows, window) => window ? rows.filter(r => r.date >= window.from && r.date <= window.to) : [];
  const complete = (rows, names) => names.length > 0 && names.every(name => new Set(rows.filter(r => r.service === name).map(r => r.date)).size === 7);
  text('period', calendar.length ? dateRange(usage.meta.from, usage.meta.to) + ' · Data as of ' + shortDate(usage.meta.to) : 'No valid usage data available');
  let showAllIssues = false;
  const globalIssue = issue => !services.includes(issue.service) || issue.code === 'unresolved-service';
  function renderIssues(selected) {
    const visible = issueData.issues.filter(i => !selected || showAllIssues || globalIssue(i) || i.service === selected);
    text('issue-count', visible.length + ' of ' + issueData.issues.length + ' reported issues');
    element('issues').replaceChildren();
    for (const issue of visible) tableRow(element('issues'), [issue.sourceRow, (issue.date ? shortDate(issue.date) : 'Invalid date') + ' / ' + issue.service, issue.code, issue.message]);
    if (!visible.length) tableRow(element('issues'), ['—', '—', '—', 'No data issues for this selection.']);
    const hidden = issueData.issues.length - visible.length;
    element('show-all-issues').hidden = hidden === 0;
    text('show-all-issues', hidden + ' more in other services, show all');
    element('comparison-issues').replaceChildren();
    for (const s of report.services.filter(s => (!selected || showAllIssues || s.service === selected) && (!s.errorComparable || !s.latencyComparable))) {
      const p = document.createElement('p');
      const reasons = [];
      if (s.previous.days < 7 || s.current.days < 7) reasons.push('Missing dates. Observed days ' + s.previous.days + '/7 → ' + s.current.days + '/7.');
      if (s.previous.latencyDays < 7 || s.current.latencyDays < 7) reasons.push('Missing latency. Measured days ' + s.previous.latencyDays + '/7 → ' + s.current.latencyDays + '/7.');
      if (s.previous.errorRate === null || s.current.errorRate === null) reasons.push('Error-rate comparison unavailable because a window has no requests.');
      p.textContent = s.service + ' · ' + reasons.join(' ');
      element('comparison-issues').append(p);
    }
    element('exclusions').replaceChildren();
    const excluded = (issueData.exclusions ?? []).filter(i => !selected || globalIssue(i) || i.service === selected);
    for (const reason of [...new Set(excluded.map(i => i.reason))]) {
      const group = excluded.filter(i => i.reason === reason);
      const size = field => group.every(i => i[field] !== null) ? (field === 'cost' ? money(group.reduce((sum, i) => sum + i[field], 0)) : number(group.reduce((sum, i) => sum + i[field], 0))) : 'unavailable';
      const link = document.createElement('a');
      link.setAttribute('href', '#data-issues');
      link.textContent = group.length + ' ' + (reason === 'unresolved-service' ? 'unresolved' : reason) + ' row(s) excluded (' + size('requests') + ' requests, ' + size('cost') + ') · Full source period';
      element('exclusions').append(link);
    }
  }
  const countComparison = (comparisons, field, format) => {
    if (!comparisons.length || comparisons.some(s => !s.current.days || !s.previous.days)) return 'Comparison unavailable';
    const daily = comparisons.some(s => s.current.days < 7 || s.previous.days < 7);
    const key = daily ? (field === 'cost' ? 'meanDailyCost' : 'meanDailyRequests') : field;
    const sum = window => comparisons.reduce((total, s) => total + s[window][key], 0);
    return change(sum('previous'), sum('current'), format) + (daily ? ' per observed day' : ' total');
  };
  function render() {
    const selected = filter.value;
    renderIssues(selected);
    const names = services.filter(s => !selected || s === selected);
    const rows = usage.records.filter(r => names.includes(r.service));
    const currentRows = inWindow(rows, windows?.current);
    const previousRows = inWindow(rows, windows?.previous);
    const current = totals(currentRows);
    const previous = totals(previousRows);
    const comparable = complete(currentRows, names) && complete(previousRows, names);
    const comparisons = report.services.filter(s => names.includes(s.service));
    const flagged = comparisons.filter(s => s.flagged);
    element('alerts').replaceChildren();
    text('windows', windows ? dateRange(windows.current.from, windows.current.to) + ' vs ' + dateRange(windows.previous.from, windows.previous.to) : 'No comparison window available.');
    for (const s of flagged) {
      const alert = document.createElement('div');
      alert.className = 'alert';
      const heading = document.createElement('h3');
      heading.textContent = s.service + ' · Investigate deterioration';
      const detail = document.createElement('p');
      const reasons = [];
      if (s.errorUp) reasons.push('Error rate ' + change(s.previous.errorRate, s.current.errorRate, percent));
      if (s.latencyUp) reasons.push('Mean daily p95 ' + change(s.previous.meanDailyP95, s.current.meanDailyP95, ms));
      detail.textContent = reasons.join(' · ');
      alert.append(heading);
      alert.append(detail);
      element('alerts').append(alert);
    }
    if (!flagged.length) {
      const p = document.createElement('p');
      p.textContent = comparisons.some(s => s.errorComparable || s.latencyComparable) ? 'No deterioration detected in comparable measurements.' : 'No comparison data available.';
      element('alerts').append(p);
    }
    text('rate', percent(current.errorRate));
    text('failures', change(previous.errorRate, current.errorRate, percent, comparable));
    text('request-change', 'Requests · ' + countComparison(comparisons, 'requests', number));
    const slowest = comparisons.filter(s => s.current.meanDailyP95 !== null).sort((a, b) => b.current.meanDailyP95 - a.current.meanDailyP95)[0];
    text('latency-label', selected ? 'Mean daily p95 · Last 7 days' : 'Slowest mean daily p95 · Last 7 days');
    text('latency', ms(slowest?.current.meanDailyP95 ?? null));
    text('latency-note', slowest ? slowest.service + ' · ' + change(slowest.previous.meanDailyP95, slowest.current.meanDailyP95, ms, slowest.latencyComparable) : 'No latency measurements available');
    text('cost', money(current.cost));
    text('unit-cost', countComparison(comparisons, 'cost', money));
    const negative = rows.filter(r => r.cost_usd < 0);
    text('cost-warning', negative.map(r => r.service + ' has ' + money(r.cost_usd) + ' on ' + shortDate(r.date) + (currentRows.includes(r) ? ', included above.' : ', outside this 7-day total.') + ' Possible credit or data error.').join(' '));
    const sparkDates = windows ? dates(windows.previous.from, windows.current.to) : [];
    const dailyValue = (date, key) => {
      const day = rows.filter(r => r.date === date);
      return day.length === names.length ? totals(day)[key] : null;
    };
    chart('rate-spark', sparkDates, [{ name: 'Error rate', values: sparkDates.map(d => dailyValue(d, 'errorRate')), flagged: flagged.some(s => s.errorUp) }], percent, windows?.current.from, true);
    chart('cost-spark', sparkDates, [{ name: 'Cost', values: sparkDates.map(d => dailyValue(d, 'cost')), flagged: false }], money, windows?.current.from, true);
    chart('latency-spark', sparkDates, [{ name: slowest?.service || 'Latency', values: sparkDates.map(d => rows.find(r => r.date === d && r.service === slowest?.service)?.p95_ms ?? null), flagged: slowest?.latencyUp }], ms, windows?.current.from, true);
    for (const [id, key, format, heading] of [['error-chart', 'errorRate', percent, 'error-chart-title'], ['p95-chart', 'p95_ms', ms, 'p95-chart-title']]) {
      const series = names.map(name => ({
        name, flagged: flagged.some(s => s.service === name),
        values: calendar.map(d => {
          const r = rows.find(r => r.date === d && r.service === name);
          return r ? (key === 'errorRate' ? (r.requests ? r.errors / r.requests : null) : r.p95_ms) : null;
        }),
      })).sort((a, b) => Number(a.flagged) - Number(b.flagged));
      const focus = flagged.find(s => key === 'errorRate' ? s.errorUp : s.latencyUp);
      const before = focus && (key === 'errorRate' ? focus.previous.errorRate : focus.previous.meanDailyP95);
      const after = focus && (key === 'errorRate' ? focus.current.errorRate : focus.current.meanDailyP95);
      text(heading, focus && before > 0 ? focus.service + ' ' + (key === 'errorRate' ? 'error rate' : 'mean daily p95') + ' rose ' + (after / before).toFixed(1) + 'x vs the previous week' : (selected ? selected + ' · ' : '') + (key === 'errorRate' ? 'Daily error rate over the recorded period' : 'Daily p95 over the recorded period'));
      chart(id, calendar, series, format, windows?.current.from);
    }
    element('services').replaceChildren();
    const ordered = names.map(name => ({ name, comparison: comparisons.find(s => s.service === name) })).sort((a, b) =>
      Number(b.comparison?.flagged ?? false) - Number(a.comparison?.flagged ?? false) ||
      (b.comparison?.current.errorRate ?? -1) - (a.comparison?.current.errorRate ?? -1));
    for (const { name, comparison: s } of ordered) {
      const serviceRows = rows.filter(r => r.service === name);
      const missing = calendar.filter(d => !serviceRows.some(r => r.date === d));
      const missingLatency = serviceRows.filter(r => r.p95_ms === null).length;
      const label = document.createElement('div');
      label.textContent = name;
      if (missing.length || missingLatency) {
        const note = document.createElement('small');
        note.textContent = [missing.length ? 'Missing ' + missing.map(shortDate).join(', ') : '', missingLatency ? missingLatency + ' missing latency measurement(s)' : ''].filter(Boolean).join(' · ');
        label.append(note);
      }
      const badge = document.createElement('span');
      const assessed = s?.errorComparable && s?.latencyComparable;
      badge.className = 'badge ' + (s?.flagged ? 'bad' : assessed ? 'stable' : 'unknown');
      badge.textContent = s?.flagged ? 'Deteriorating' : assessed ? 'Stable' : 'Incomplete';
      const cost = document.createElement('div');
      const c = totals(inWindow(serviceRows, windows?.current)).cost;
      cost.textContent = money(c);
      const costChange = document.createElement('small');
      costChange.textContent = countComparison(s ? [s] : [], 'cost', money);
      cost.append(costChange);
      const negatives = serviceRows.filter(r => r.cost_usd < 0);
      if (negatives.length) {
        const warning = document.createElement('span');
        warning.className = 'cost-icon';
        warning.textContent = '⚠';
        warning.setAttribute('tabindex', '0');
        const description = negatives.map(r => money(r.cost_usd) + ' on ' + shortDate(r.date) + '; possible credit or error. ' + (inWindow([r], windows?.current).length ? 'Included in this total.' : 'Outside this 7-day total.')).join(' ');
        warning.setAttribute('title', description);
        warning.setAttribute('aria-label', description);
        cost.append(warning);
      }
      const metricCell = (current, previous, format, comparable) => {
        const container = document.createElement('div');
        container.textContent = format(current);
        const detail = document.createElement('small');
        detail.textContent = change(previous, current, format, comparable);
        container.append(detail);
        return container;
      };
      tableRow(element('services'), [label, badge,
        metricCell(s?.current.errorRate ?? null, s?.previous.errorRate ?? null, percent, s?.errorComparable),
        metricCell(s?.current.meanDailyP95 ?? null, s?.previous.meanDailyP95 ?? null, ms, s?.latencyComparable), cost]);
    }
    element('daily-section').hidden = !selected;
    element('daily').replaceChildren();
    if (selected) for (const date of calendar) {
      const r = rows.find(r => r.date === date);
      tableRow(element('daily'), r ? [shortDate(date), number(r.requests), number(r.errors), ms(r.p95_ms), money(r.cost_usd)] : [shortDate(date), 'Missing record', '—', '—', '—']);
    }
  }
  filter.disabled = false;
  filter.addEventListener('change', () => { showAllIssues = false; render(); });
  element('show-all-issues').addEventListener('click', () => { showAllIssues = true; renderIssues(filter.value); });
  render();
  element('dashboard').hidden = false;
}
start().catch(error => {
  text('error', error.message);
  element('error').hidden = false;
  text('period', 'Data could not be loaded');
});
