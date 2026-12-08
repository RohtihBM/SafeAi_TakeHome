const element = id => document.getElementById(id);
const number = value => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
const percent = value => value === null ? 'Unavailable' : (value * 100).toFixed(2) + '%';
const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
const ms = value => value === null ? 'Unavailable' : number(value) + ' ms';
const text = (id, value) => { element(id).textContent = value; };
function tableRow(parent, values) {
  const row = document.createElement('tr');
  for (const value of values) {
    const cell = document.createElement('td');
    cell.textContent = value;
    row.append(cell);
  }
  parent.append(row);
}
function totals(rows) {
  const requests = rows.reduce((sum, r) => sum + r.requests, 0);
  const errors = rows.reduce((sum, r) => sum + r.errors, 0);
  const cost = rows.reduce((sum, r) => sum + r.cost_usd, 0);
  return { requests, errors, cost, errorRate: requests ? errors / requests : null };
}
async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Could not load usage data. Refresh to retry.');
  return response.json();
}
function dates(from, to) {
  if (!from || !to) return [];
  const result = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += 86400000) {
    result.push(new Date(time).toISOString().slice(0, 10));
  }
  return result;
}
async function start() {
  const [usage, report, issueData, services] = await Promise.all([
    get('/api/usage'), get('/api/summary'), get('/api/issues'), get('/api/services'),
  ]);
  const filter = element('service');
  for (const service of services) {
    const option = document.createElement('option');
    option.value = service;
    option.textContent = service;
    filter.append(option);
  }
  const calendar = dates(usage.meta.from, usage.meta.to);
  text('period', usage.meta.count ? usage.meta.from + ' – ' + usage.meta.to + ' · Latest data ' + usage.meta.to : 'No valid usage data available');
  text('issue-count', issueData.issues.length + ' reported issues · ' + issueData.unresolvedRecords.length + ' unresolved record' + (issueData.unresolvedRecords.length === 1 ? '' : 's'));
  for (const issue of issueData.issues) {
    tableRow(element('issues'), [issue.sourceRow, issue.date + ' / ' + issue.service, issue.code, issue.message]);
  }
  if (!issueData.issues.length) tableRow(element('issues'), ['—', '—', '—', 'No data issues reported.']);

  function render() {
    const selected = filter.value;
    const rows = usage.records.filter(r => !selected || r.service === selected);
    const sum = totals(rows);
    const comparisons = report.services.filter(s => !selected || s.service === selected);
    element('alerts').replaceChildren();
    text('windows', report.windows ? report.windows.current.from + ' – ' + report.windows.current.to + ' compared with ' + report.windows.previous.from + ' – ' + report.windows.previous.to : 'No comparison window available.');
    const flagged = comparisons.filter(s => s.flagged);
    for (const s of flagged) {
      const alert = document.createElement('div');
      alert.className = 'alert';
      const heading = document.createElement('h3');
      heading.textContent = s.service + ' · Investigate deterioration';
      alert.append(heading);
      const detail = document.createElement('p');
      const reasons = [];
      if (s.errorUp) reasons.push('Error rate ' + percent(s.previous.errorRate) + ' → ' + percent(s.current.errorRate));
      if (s.latencyUp) reasons.push('Mean daily p95 ' + ms(s.previous.meanDailyP95) + ' → ' + ms(s.current.meanDailyP95));
      detail.textContent = reasons.join(' · ');
      alert.append(detail);
      element('alerts').append(alert);
    }
    if (!flagged.length) {
      const p = document.createElement('p');
      p.textContent = comparisons.length ? 'No deterioration detected in comparable measurements.' : 'No comparison data available.';
      element('alerts').append(p);
    }
    for (const s of comparisons.filter(s => !s.errorComparable || !s.latencyComparable)) {
      const p = document.createElement('p');
      const reasons = [];
      if (s.previous.days < 7 || s.current.days < 7) reasons.push('Missing dates. Observed days ' + s.previous.days + '/7 → ' + s.current.days + '/7.');
      if (s.previous.latencyDays < 7 || s.current.latencyDays < 7) reasons.push('Missing latency. Measured days ' + s.previous.latencyDays + '/7 → ' + s.current.latencyDays + '/7.');
      if (s.previous.errorRate === null || s.current.errorRate === null) reasons.push('Error-rate comparison unavailable because a window has no requests.');
      p.textContent = s.service + ' · ' + reasons.join(' ');
      element('alerts').append(p);
    }
    text('rate', percent(sum.errorRate));
    text('failures', number(sum.errors) + ' errors / ' + number(sum.requests) + ' requests · Full period');
    const latestRows = rows.filter(r => r.date === usage.meta.to);
    const available = latestRows.filter(r => r.p95_ms !== null).sort((a, b) => b.p95_ms - a.p95_ms);
    text('latency-label', selected ? 'Latest-day p95' : 'Slowest latest-day p95');
    text('latency', ms(available[0]?.p95_ms ?? null));
    text('latency-note', available.length ? available[0].service + ' · ' + usage.meta.to + ' · ' + available.length + '/' + (selected ? 1 : services.length) + ' services measured' : 'No measurement on latest dataset date');
    text('cost', rows.length ? money(sum.cost) : 'Unavailable');
    text('unit-cost', sum.requests ? money(sum.cost / sum.requests * 1000) + ' per 1,000 requests · Full period' : 'Cost per request unavailable');
    const negative = rows.filter(r => r.cost_usd < 0);
    text('cost-warning', negative.map(r => r.service + ': includes ' + money(r.cost_usd) + ' on ' + r.date + '; possible credit or data error.').join(' '));
    element('services').replaceChildren();
    for (const service of services.filter(s => !selected || selected === s)) {
      const serviceRows = rows.filter(r => r.service === service);
      const t = totals(serviceRows);
      const latest = serviceRows.find(r => r.date === usage.meta.to);
      const missing = calendar.filter(date => !serviceRows.some(r => r.date === date));
      const hasNegative = serviceRows.some(r => r.cost_usd < 0);
      tableRow(element('services'), [service, percent(t.errorRate), ms(latest?.p95_ms ?? null), (serviceRows.length ? money(t.cost) : 'Unavailable') + (hasNegative ? ' · signed negative cost included' : ''), serviceRows.length + '/' + calendar.length + ' days' + (missing.length ? ' · Missing ' + missing.join(', ') : '')]);
    }
    element('daily-section').hidden = !selected;
    element('daily').replaceChildren();
    if (selected) {
      for (const date of calendar) {
        const r = rows.find(r => r.date === date);
        tableRow(element('daily'), r ? [date, number(r.requests), number(r.errors), ms(r.p95_ms), money(r.cost_usd)] : [date, 'Missing record', '—', '—', '—']);
      }
    }
  }
  filter.disabled = false;
  filter.addEventListener('change', render);
  render();
  element('dashboard').hidden = false;
}
start().catch(error => {
  text('error', error.message);
  element('error').hidden = false;
  text('period', 'Data could not be loaded');
});
