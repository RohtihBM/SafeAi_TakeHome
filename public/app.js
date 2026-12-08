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
function relativeChange(previous, current, kind) {
  if (previous === null || current === null) return 'Not enough data to compare';
  if (previous === current) return 'Unchanged from last week';
  if (kind === 'cost' && (previous <= 0 || current < 0)) {
    const delta = current - previous;
    return (delta >= 0 ? '+' : '') + money(delta) + ' in cost since last week';
  }
  if (previous <= 0) return 'Up from zero last week';
  const ratio = current / previous;
  if (ratio > 1) {
    if (ratio < 1.05) {
      const amount = (ratio - 1) * 100;
      return (amount < 0.1 ? 'Less than 0.1%' : amount.toFixed(1) + '%') +
        (kind === 'speed' ? ' slower' : kind === 'cost' ? ' higher cost' : kind === 'errors' ? ' higher chance of a request failing' : ' more requests') + ' than last week';
    }
    return ratio.toFixed(1) + 'x ' + ({ errors: 'as likely to fail as last week', speed: 'slower than last week', cost: 'the cost of last week', requests: 'the requests of last week' }[kind]);
  }
  return Math.max(0.1, (1 - ratio) * 100).toFixed(1) + '% ' + ({ errors: 'lower chance of a request failing', speed: 'faster', cost: 'lower cost', requests: 'fewer requests' }[kind]) + ' than last week';
}
function change(previous, current, format, comparable = true) {
  if (!comparable || previous === null || current === null) return 'Not enough data to compare';
  const kind = format === money ? 'cost' : format === percent ? 'errors' : format === ms ? 'speed' : 'requests';
  return relativeChange(previous, current, kind) + ' · ' + format(previous) + ' last week';
}
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  text('toast', message);
  element('toast').hidden = false;
  toastTimer = setTimeout(() => { element('toast').hidden = true; }, 8000);
}
function button(label, handler) {
  const node = document.createElement('button');
  node.setAttribute('type', 'button');
  node.textContent = label;
  node.addEventListener('click', handler);
  return node;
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
// Solid lines and points use measured values only. Dashed bridges show the trend across missing days.
function chart(id, calendar, series, format, shadedFrom, compact = false) {
  const host = element(id);
  host.replaceChildren();
  const width = compact ? 300 : 960;
  const height = compact ? 55 : 260;
  const left = compact ? 2 : 95;
  const right = compact ? 2 : 130;
  const top = compact ? 14 : 52;
  const bottom = compact ? 4 : 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const values = series.flatMap(s => s.values.filter(v => v !== null));
  const max = Math.max(...values, 0) * 1.12 || 1;
  const min = Math.min(...values, 0) * 1.12;
  const x = i => left + (calendar.length > 1 ? i / (calendar.length - 1) : 0) * plotWidth;
  const y = v => top + plotHeight * (1 - (v - min) / (max - min));
  const svg = svgNode('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': host.getAttribute('aria-label') || (compact ? 'Daily values over this week and last week' : 'Daily service trends. Grey bands mark missing data; dashed lines bridge missing days without measurements.') });
  const start = calendar.findIndex(d => d >= shadedFrom);
  if (start >= 0) svg.append(svgNode('rect', { x: x(start), y: top, width: width - right - x(start), height: plotHeight, fill: '#f1f3f5' }));
  if (!compact) {
    for (const value of [min, (max + min) / 2, max]) {
      svg.append(svgNode('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), stroke: '#e4e8ec' }));
      svg.append(svgNode('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' }, format(value)));
    }
    svg.append(svgNode('text', { x: left - 8, y: 24, 'text-anchor': 'end', class: 'axis-unit' }, format === percent ? '%' : format === ms ? 'ms' : 'USD'));
    const ticks = calendar.map((_, i) => i).filter(i => i % 5 === 0 || i === calendar.length - 1);
    for (const index of ticks) {
      if (calendar[index]) svg.append(svgNode('text', { x: x(index), y: height - 10, 'text-anchor': 'middle' }, shortDate(calendar[index])));
    }
  }
  const missingDays = calendar.flatMap((date, index) => {
    const missing = series.filter(s => s.values[index] === null);
    return missing.length ? [{ date, index, reasons: missing.map(s => s.missingReasons?.[index] || s.name + ': measurement not recorded') }] : [];
  });
  const step = calendar.length > 1 ? plotWidth / (calendar.length - 1) : plotWidth;
  const missingLabels = [];
  for (const missing of missingDays) {
    const band = svgNode('g', { class: 'missing-band', tabindex: 0, role: 'img', 'aria-label': shortDate(missing.date) + ': ' + missing.reasons.join('; ') });
    const bandStart = Math.max(left, x(missing.index) - step / 2);
    const bandEnd = Math.min(width - right, x(missing.index) + step / 2);
    band.append(svgNode('title', {}, shortDate(missing.date) + ': ' + missing.reasons.join('; ')));
    band.append(svgNode('rect', { x: bandStart, y: compact ? 0 : 5, width: bandEnd - bandStart, height: top + plotHeight - (compact ? 0 : 5), fill: '#e1e5e9', opacity: 0.65 }));
    // Adjacent bands share a label so a run of missing days stays legible.
    const previousMissing = missingDays.some(day => day.index === missing.index - 1);
    if (!previousMissing) {
      let runEnd = missing.index;
      while (missingDays.some(day => day.index === runEnd + 1)) runEnd += 1;
      missingLabels.push(svgNode('text', { x: (x(missing.index) + x(runEnd)) / 2, y: compact ? 9 : 24, 'text-anchor': 'middle', class: compact ? 'gap-label compact-label' : 'gap-label' }, 'No data'));
    }
    svg.append(band);
  }
  for (const label of missingLabels) svg.append(label);
  for (const s of series) {
    const color = s.flagged ? '#bd3535' : (compact ? '#526d84' : '#b3bac2');
    let path = '';
    let segment = false;
    let previousIndex = -1;
    s.values.forEach((value, i) => {
      if (value === null) { segment = false; return; }
      if (previousIndex >= 0 && i - previousIndex > 1) {
        svg.append(svgNode('line', {
          x1: x(previousIndex), y1: y(s.values[previousIndex]), x2: x(i), y2: y(value),
          stroke: color, 'stroke-width': 1, 'stroke-dasharray': '4 4', class: 'gap-bridge',
          'aria-label': s.name + ': trend across missing days, not measured values',
        }));
      }
      previousIndex = i;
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
  if (!compact) {
    const note = element(id + '-note');
    note.hidden = missingDays.length === 0;
    note.textContent = missingDays.length ? missingDays.length + (missingDays.length === 1 ? ' day missing (' : ' days missing (') +
      missingDays.map(d => shortDate(d.date)).join(', ') + ') · ' +
      [...new Set(missingDays.flatMap(d => d.reasons))].join('; ') + ' · Dashed lines show the trend, not measurements.' : '';
  }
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
  function missingReason(service, date, key) {
    const row = usage.records.find(r => r.service === service && r.date === date);
    if (!row) {
      const missingServices = services.filter(name => !usage.records.some(r => r.service === name && r.date === date));
      const unresolved = issueData.issues.some(i => i.date === date && i.code === 'unresolved-service');
      return service + (unresolved && missingServices.length === 1 ? ': record missing; likely matching row unresolved and excluded' : ': no record for this date');
    }
    return service + (key === 'p95_ms' ? ': response time not recorded' : ': no requests recorded, so failure percentage is unavailable');
  }
  const inWindow = (rows, window) => window ? rows.filter(r => r.date >= window.from && r.date <= window.to) : [];
  const complete = (rows, names) => names.length > 0 && names.every(name => new Set(rows.filter(r => r.service === name).map(r => r.date)).size === 7);
  text('period', calendar.length ? dateRange(usage.meta.from, usage.meta.to) + ' · Data as of ' + shortDate(usage.meta.to) : 'No valid usage data available');
  const demoStates = new Map();
  let reviewed = false;
  let lastSummary = '';
  const issueLabels = { duplicate: 'Repeated row', conflict: 'Values disagree', invalid: 'Invalid measurement', 'unresolved-service': 'Unknown service', 'negative-cost': 'Possible credit', 'missing-latency': 'Response time missing', 'out-of-order': 'Dates out of order' };
  const issueExplanation = issue => {
    switch (issue.code) {
      case 'duplicate': return issue.message.replace('Exact duplicate of row', 'Repeated copy of row').replace('; excluded from calculations.', '; counted only once.');
      case 'conflict': return issue.message.replace('Conflicts with row', 'Disagrees with row').replace('for the same date and service; later row excluded.', 'for this service and date. We kept the earlier row.');
      case 'unresolved-service': return 'Left out of totals because the service is unknown.' + (issue.message.includes(' Probably ') ? issue.message.slice(issue.message.indexOf(' Probably ')).replace('the only known service missing on this date', 'the only service with no record that day') : '');
      case 'negative-cost': return 'Kept the negative amount. It may be a credit or a mistake.';
      case 'missing-latency': return 'Response time is unavailable. Other valid measurements are kept.';
      case 'out-of-order': return 'Put the records in date order.';
      default: return issue.message.replace('Excluded from calculations.', 'Left out of totals.').replace('nonnegative safe integer', 'whole number from zero to 9,007,199,254,740,991').replace('finite', 'valid');
    }
  };
  let showAllIssues = false;
  const globalIssue = issue => !services.includes(issue.service) || issue.code === 'unresolved-service';
  function renderIssues(selected) {
    const visible = issueData.issues.filter(i => !selected || showAllIssues || globalIssue(i) || i.service === selected);
    text('issue-count', visible.length + ' of ' + issueData.issues.length + ' data notes');
    element('issues').replaceChildren();
    for (const issue of visible) tableRow(element('issues'), [issue.sourceRow, (issue.date ? shortDate(issue.date) : 'Invalid date') + ' / ' + issue.service, issueLabels[issue.code] || 'Data problem', issueExplanation(issue)]);
    if (!visible.length) tableRow(element('issues'), ['—', '—', '—', 'No data notes for this service.']);
    const hidden = issueData.issues.length - visible.length;
    element('show-all-issues').hidden = hidden === 0;
    text('show-all-issues', hidden + ' more in other services, show all');
    element('comparison-issues').replaceChildren();
    for (const s of report.services.filter(s => (!selected || showAllIssues || s.service === selected) && (!s.errorComparable || !s.latencyComparable))) {
      const p = document.createElement('p');
      const reasons = [];
      if (s.previous.days < 7 || s.current.days < 7) reasons.push('Days recorded: ' + s.previous.days + ' of 7 last week, ' + s.current.days + ' of 7 this week.');
      if (s.previous.latencyDays < 7 || s.current.latencyDays < 7) reasons.push('Response times recorded: ' + s.previous.latencyDays + ' of 7 days last week, ' + s.current.latencyDays + ' of 7 this week.');
      if (s.previous.errorRate === null || s.current.errorRate === null) reasons.push('Cannot compare failures because one week has no requests.');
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
      link.textContent = group.length + ' ' + ({ 'unresolved-service': 'unknown-service', duplicate: 'repeated', conflict: 'conflicting', invalid: 'invalid' }[reason] || reason) + ' row' + (group.length === 1 ? '' : 's') + ' left out (' + size('requests') + ' requests, ' + size('cost') + ') · All dates in the file';
      element('exclusions').append(link);
    }
  }
  const countComparison = (comparisons, field, format) => {
    if (!comparisons.length || comparisons.some(s => !s.current.days || !s.previous.days)) return 'Not enough data to compare';
    const daily = comparisons.some(s => s.current.days < 7 || s.previous.days < 7);
    const key = daily ? (field === 'cost' ? 'meanDailyCost' : 'meanDailyRequests') : field;
    const sum = window => comparisons.reduce((total, s) => total + s[window][key], 0);
    return format(sum('current')) + (daily ? '/day' : ' this week') + ' · ' + change(sum('previous'), sum('current'), format) + (daily ? ' · Per recorded day in both weeks' : '');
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
    const allAssessed = names.length > 0 && comparisons.length === names.length && comparisons.every(s => s.errorComparable && s.latencyComparable);
    element('attention-title').parentElement?.classList.toggle('healthy', !flagged.length && allAssessed);
    text('attention-title', flagged.length ? flagged.length + (flagged.length === 1 ? ' service needs attention' : ' services need attention') : allAssessed ? (selected ? selected + ' is healthy' : 'All services healthy') : 'No problems found · Some data is missing');
    text('windows', windows ? dateRange(windows.current.from, windows.current.to) + ' vs ' + dateRange(windows.previous.from, windows.previous.to) : 'Not enough data for a weekly check.');
    for (const s of flagged) {
      const alert = document.createElement('div');
      alert.className = 'alert';
      const heading = document.createElement('h3');
      heading.textContent = s.service + ' is ' + (s.errorUp && s.latencyUp ? 'failing more and running slower' : s.errorUp ? 'failing more requests' : 'running slower');
      const detail = document.createElement('p');
      const reasons = [];
      if (s.errorUp) reasons.push(change(s.previous.errorRate, s.current.errorRate, percent) + ' → ' + percent(s.current.errorRate) + ' this week');
      if (s.latencyUp) reasons.push(change(s.previous.meanDailyP95, s.current.meanDailyP95, ms) + ' → ' + ms(s.current.meanDailyP95) + ' this week');
      detail.textContent = reasons.join(' · ');
      alert.append(heading);
      alert.append(detail);
      const next = document.createElement('p');
      next.className = 'next-step';
      next.textContent = 'Ask the service owner to investigate recent changes and check failed requests.';
      alert.append(next);
      const actions = document.createElement('div');
      actions.className = 'actions';
      const state = document.createElement('span');
      state.className = 'demo-tags';
      const updateTags = () => { state.textContent = [...(demoStates.get(s.service) || [])].join(' · '); };
      updateTags();
      for (const [label, tag, message] of [
        ['Escalate to owner', 'Escalated', 'notify the owner of '],
        ['Create ticket', 'Ticket created', 'create a ticket for '],
        ['Snooze for today', 'Snoozed for today', 'snooze alerts for '],
      ]) {
        actions.append(button(label, () => {
          const states = demoStates.get(s.service) || new Set();
          states.add(tag);
          demoStates.set(s.service, states);
          updateTags();
          toast('Demo only: would ' + message + s.service);
        }));
      }
      actions.setAttribute('aria-label', 'Demo actions for ' + s.service);
      alert.append(actions);
      alert.append(state);
      element('alerts').append(alert);
    }
    if (!flagged.length) {
      const p = document.createElement('p');
      p.textContent = allAssessed ? 'No service is failing more or running significantly slower. No action needed.' : 'No service problems found in the available data. Check the missing measurements in Data notes.';
      element('alerts').append(p);
    }
    text('rate', percent(current.errorRate));
    text('failures', change(previous.errorRate, current.errorRate, percent, comparable));
    text('request-change', 'Request volume · ' + countComparison(comparisons, 'requests', number));
    const slowest = comparisons.filter(s => s.current.meanDailyP95 !== null).sort((a, b) => b.current.meanDailyP95 - a.current.meanDailyP95)[0];
    text('latency-label', selected ? 'Slow responses this week' : 'Slowest service this week');
    text('latency', ms(slowest?.current.meanDailyP95 ?? null));
    text('latency-note', slowest ? slowest.service + ' · ' + change(slowest.previous.meanDailyP95, slowest.current.meanDailyP95, ms, slowest.latencyComparable) : 'No response times available');
    text('cost', money(current.cost));
    text('unit-cost', countComparison(comparisons, 'cost', money));
    const negative = rows.filter(r => r.cost_usd < 0);
    text('cost-warning', negative.map(r => r.service + ' has ' + money(r.cost_usd) + ' on ' + shortDate(r.date) + (currentRows.includes(r) ? ', included above.' : ', outside this week’s total.') + ' Check whether this is a credit or a mistake.').join(' '));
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
        missingReasons: calendar.map(d => missingReason(name, d, key)),
        values: calendar.map(d => {
          const r = rows.find(r => r.date === d && r.service === name);
          return r ? (key === 'errorRate' ? (r.requests ? r.errors / r.requests : null) : r.p95_ms) : null;
        }),
      })).sort((a, b) => Number(a.flagged) - Number(b.flagged));
      const focus = flagged.find(s => key === 'errorRate' ? s.errorUp : s.latencyUp);
      const before = focus && (key === 'errorRate' ? focus.previous.errorRate : focus.previous.meanDailyP95);
      const after = focus && (key === 'errorRate' ? focus.current.errorRate : focus.current.meanDailyP95);
      text(heading, focus && before > 0 ? focus.service + ': ' + relativeChange(before, after, key === 'errorRate' ? 'errors' : 'speed') : (selected ? selected + ' · ' : '') + (key === 'errorRate' ? 'Requests failing each day' : 'Time for 95% of requests to finish'));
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
        note.textContent = [missing.length ? 'Missing ' + missing.map(shortDate).join(', ') : '', missingLatency ? missingLatency + (missingLatency === 1 ? ' day without response times' : ' days without response times') : ''].filter(Boolean).join(' · ');
        label.append(note);
      }
      const badge = document.createElement('span');
      const assessed = s?.errorComparable && s?.latencyComparable;
      badge.className = 'badge ' + (s?.flagged ? 'bad' : assessed ? 'stable' : 'unknown');
      badge.textContent = s?.flagged ? (s.errorUp ? 'Failing more' : 'Slower') : assessed ? 'Healthy' : 'Missing data';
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
        const description = negatives.map(r => money(r.cost_usd) + ' on ' + shortDate(r.date) + '; may be a credit or mistake. ' + (inWindow([r], windows?.current).length ? 'Included in this total.' : 'Outside this week’s total.')).join(' ');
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
    const reportFlagged = report.services.filter(s => s.flagged);
    const steady = report.services.filter(s => !s.flagged && s.errorComparable && s.latencyComparable).length;
    const missing = services.length - reportFlagged.length - steady;
    const problems = reportFlagged.map(s => s.service + ': ' + [
      s.errorUp ? relativeChange(s.previous.errorRate, s.current.errorRate, 'errors') : '',
      s.latencyUp ? relativeChange(s.previous.meanDailyP95, s.current.meanDailyP95, 'speed') : '',
    ].filter(Boolean).join(' and '));
    const notes = [
      ['duplicate', 'repeated row removed'],
      ['unresolved-service', 'row with an unknown service left out'],
      ['conflict', 'conflicting row left out'],
      ['invalid', 'invalid row left out'],
      ['negative-cost', 'possible credit to check'],
      ['missing-latency', 'missing response time'],
    ].flatMap(([code, label]) => {
      const count = issueData.issues.filter(i => i.code === code).length;
      return count ? [count + ' ' + (count > 1 ? label.replace('row ', 'rows ').replace('time', 'times').replace('credit ', 'credits ') : label)] : [];
    });
    lastSummary = 'Service health, ' + (usage.meta.to ? shortDate(usage.meta.to) : 'no data') + '. ' +
      reportFlagged.length + ' service' + (reportFlagged.length === 1 ? '' : 's') + ' need' + (reportFlagged.length === 1 ? 's' : '') + ' attention. ' +
      problems.join('. ') + (problems.length ? '. ' : '') +
      steady + (steady === 1 ? ' service healthy. ' : ' services healthy. ') + (missing ? missing + (missing === 1 ? ' service needs' : ' services need') + ' more data. ' : '') +
      'Next step: ' + (reportFlagged.length ? 'ask service owners to investigate recent changes and failed requests.' : (missing ? 'check missing data.' : 'no action needed.')) +
      (notes.length ? ' Data notes: ' + notes.join(', ') + '.' : '');
    element('daily-section').hidden = !selected;
    element('daily').replaceChildren();
    if (selected) for (const date of calendar) {
      const r = rows.find(r => r.date === date);
      tableRow(element('daily'), r ? [shortDate(date), number(r.requests), number(r.errors), ms(r.p95_ms), money(r.cost_usd)] : [shortDate(date), 'Missing record', '—', '—', '—']);
    }
  }
  element('copy-summary').disabled = false;
  element('copy-summary').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastSummary);
      toast('Daily summary copied. Ready to paste into Slack or email.');
    } catch {
      toast('Could not copy. Select and copy the daily summary below.');
      text('copy-fallback', lastSummary);
      element('copy-fallback').hidden = false;
    }
  });
  element('review-page').disabled = false;
  element('review-page').addEventListener('click', () => {
    reviewed = true;
    text('review-state', 'Reviewed this session');
    text('review-page', 'Reviewed');
    element('review-page').disabled = reviewed;
    toast('Demo only: marked this page as reviewed for this session.');
  });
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
