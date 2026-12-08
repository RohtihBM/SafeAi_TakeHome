import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Command } from 'cmdk';
import {
  Activity, ArrowDownRight, ArrowUpRight, Check, CheckCheck, ChevronDown, ChevronRight,
  CircleAlert, Command as CommandIcon, Copy, ExternalLink, Layers3, Moon, Plus,
  Search, Send, Sun, Timer, TriangleAlert, X,
} from 'lucide-react';
import { Card, Button, Badge, cn } from './ui';
const Changes = lazy(() => import('./Charts').then(module => ({ default: module.Changes })));
const Trend = lazy(() => import('./Charts').then(module => ({ default: module.Trend })));
const LazySparkline = lazy(() => import('./Charts').then(module => ({ default: module.Sparkline })));
function Sparkline(props: ComponentProps<typeof LazySparkline>) {
  return <Suspense fallback={<div className="sparkline skeleton" />}><LazySparkline {...props} /></Suspense>;
}
import {
  type Dataset, type Metric, type Service, dates, deltaLabel, formatValue,
  metricNames, money, ms, number, percent, ratioLabel, shortDate, sortedServices, summary, weeklyRows,
} from './model';

const metrics: Metric[] = ['error', 'latency', 'cost'];
const issueNames: Record<string, string> = {
  duplicate: 'Duplicate removed', conflict: 'Conflicting values', invalid: 'Invalid row',
  'unresolved-service': 'Unknown service', 'negative-cost': 'Credit to check',
  'missing-latency': 'Response time missing', 'out-of-order': 'Dates reordered',
};
function issueNote(code: string, message: string) {
  if (code === 'duplicate') return message.replace('Exact duplicate of row', 'Copy of row').replace('; excluded from calculations.', ' · Counted once');
  if (code === 'unresolved-service') return 'Excluded' + (message.includes(' Probably ') ? ' · ' + message.slice(message.indexOf(' Probably ') + 1).split(',')[0] : '');
  if (code === 'negative-cost') return 'Kept as recorded';
  if (code === 'missing-latency') return 'Other values kept';
  if (code === 'out-of-order') return 'Sorted by date';
  return message;
}
function serviceStatus(service?: Service) {
  if (service?.flagged) return { tone: 'red' as const, label: service.errorUp ? 'Failing more' : 'Slower' };
  if (!service || !service.errorComparable || !service.latencyComparable) return { tone: 'amber' as const, label: 'Missing data' };
  return { tone: 'green' as const, label: 'Healthy' };
}
function MetricCard({ title, value, delta, spark, note, children }: { title: string; value: string; delta: string; spark: ReactNode; note?: string; children?: ReactNode }) {
  return <Card className="metric-card">
    <div className="card-eyebrow">{title}{children}</div>
    <div className="metric-reading"><strong>{value}</strong><span className="delta-pill" title="vs last week" aria-label={delta + ' vs last week'}>{delta.startsWith('−') ? <ArrowDownRight size={12} /> : delta.startsWith('+') ? <ArrowUpRight size={12} /> : null}{delta}</span></div>
    <div className="metric-bottom"><span>{note || 'vs last week'}</span>{spark}</div>
  </Card>;
}

export default function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState('');
  const [metric, setMetric] = useState<Metric>('error');
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [tags, setTags] = useState<Record<string, string[]>>({});
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [showCopy, setShowCopy] = useState(false);
  const paletteRef = useRef<HTMLDialogElement>(null);
  const switcherRef = useRef<HTMLButtonElement>(null);
  const metricRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    const load = async (path: string) => {
      const response = await fetch(path, { signal: controller.signal });
      if (!response.ok) throw new Error('Data unavailable');
      return response.json();
    };
    Promise.all([load('/api/usage'), load('/api/summary'), load('/api/services'), load('/api/issues')])
      .then(([usage, report, services, issues]) => setData({ usage, report, services, issues }))
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Data unavailable'); });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('service-theme', theme); } catch { /* Theme still works without storage. */ }
  }, [theme]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette(open => !open);
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, []);
  useEffect(() => {
    if (palette && !paletteRef.current?.open) {
      setQuery('');
      paletteRef.current?.showModal();
      paletteRef.current?.querySelector('input')?.focus();
    }
    if (!palette && paletteRef.current?.open) paletteRef.current.close();
  }, [palette]);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(timeout);
  }, [toast]);

  function choose(service: string) {
    setSelected(service);
    setPalette(false);
    setShowAllIssues(false);
    requestAnimationFrame(() => switcherRef.current?.focus());
  }
  function demo(service: string, tag: string, action: string) {
    setTags(current => ({ ...current, [service]: [...new Set([...(current[service] || []), tag])] }));
    setToast('Demo only · ' + action + ' ' + service);
  }
  async function copySummary() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(summary(data));
      setToast('Summary copied');
    } catch {
      setShowCopy(true);
      setToast('Copy unavailable · Select summary below');
    }
  }

  const comparisons = data?.report.services.filter(s => !selected || s.service === selected) ?? [];
  const flagged = comparisons.filter(s => s.flagged);
  const fullyAssessed = Boolean(data && comparisons.length === (selected ? 1 : data.services.length) && comparisons.length && comparisons.every(s => s.errorComparable && s.latencyComparable));
  const current = data ? weeklyRows(data, selected) : [];
  const requestCount = current.reduce((sum, row) => sum + row.requests, 0);
  const errorRate = requestCount ? current.reduce((sum, row) => sum + row.errors, 0) / requestCount : null;
  const cost = current.length ? current.reduce((sum, row) => sum + row.cost_usd, 0) : null;
  const slowest = [...comparisons].filter(s => s.current.meanDailyP95 !== null).sort((a, b) => b.current.meanDailyP95! - a.current.meanDailyP95!)[0];
  const previousRequests = comparisons.reduce((sum, s) => sum + s.previous.requests, 0);
  const previousError = previousRequests ? comparisons.reduce((sum, s) => sum + (s.previous.errorRate ?? 0) * s.previous.requests, 0) / previousRequests : null;
  const errorComparable = comparisons.length > 0 && comparisons.every(s => s.errorComparable);
  const dailyCost = comparisons.some(s => s.previous.days < 7 || s.current.days < 7);
  const costComparable = comparisons.length > 0 && comparisons.every(s => s.previous.days > 0 && s.current.days > 0);
  const costBefore = comparisons.reduce((sum, s) => sum + (dailyCost ? s.previous.meanDailyCost ?? 0 : s.previous.cost), 0);
  const costAfter = comparisons.reduce((sum, s) => sum + (dailyCost ? s.current.meanDailyCost ?? 0 : s.current.cost), 0);
  const visibleIssues = data?.issues.issues.filter(issue => !selected || showAllIssues || issue.service === selected || !data.services.includes(issue.service)) ?? [];
  const hiddenIssues = (data?.issues.issues.length ?? 0) - visibleIssues.length;
  const excluded = data?.issues.exclusions.filter(issue => !selected || issue.service === selected || !data.services.includes(issue.service)) ?? [];
  const negative = data?.usage.records.filter(row => row.cost_usd < 0 && (!selected || row.service === selected)) ?? [];
  const calendar = data ? dates(data.usage.meta.from, data.usage.meta.to) : [];
  const allRows = data ? sortedServices(data, metric) : [];
  const sorted = allRows;
  const chartLabel = flagged.length ? flagged.map(s => s.service + ': ' + (metric === 'error' && s.errorUp ? ratioLabel(s.previous.errorRate, s.current.errorRate, 'error rate') : metric === 'latency' && s.latencyUp ? ratioLabel(s.previous.meanDailyP95, s.current.meanDailyP95, 'slower') : metricNames[metric])).join(' · ') : selected || 'All services';

  return <div className="app-shell min-h-screen">
    <header className="topbar">
      <div className="brand"><span className="brand-icon"><Activity size={17} strokeWidth={1.7} /></span><h1>Service health</h1><span className="header-divider" /><span className="date-chip"><span className="live-dot" />Data as of {data?.usage.meta.to ? shortDate(data.usage.meta.to) : '—'}</span></div>
      <div className="topbar-actions">
        <button ref={switcherRef} className="ui-button button-outline service-switcher" onClick={() => setPalette(true)} disabled={!data} aria-haspopup="dialog" aria-label={'Service filter: ' + (selected || 'All services')}>
          <Layers3 size={14} /><span>{selected || 'All services'}</span><kbd>⌘K</kbd><ChevronDown size={13} />
        </button>
        <Button onClick={copySummary} disabled={!data} className="copy-button" aria-label="Copy summary"><Copy size={14} /><span>Copy summary</span></Button>
        <Button variant="ghost" className="icon-button" aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'} onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</Button>
      </div>
    </header>

    <main className="page">
      <div className="page-heading"><div><p className="eyebrow">OPERATIONS</p><h2>Daily overview<span className="heading-dot">.</span></h2><p className="page-period">{data?.usage.meta.from && data.usage.meta.to ? shortDate(data.usage.meta.from) + ' – ' + shortDate(data.usage.meta.to) + ', ' + data.usage.meta.to.slice(0, 4) : 'Latest service activity'}</p></div>
        <Button variant={reviewed ? 'ghost' : 'outline'} disabled={!data || reviewed} onClick={() => { setReviewed(true); setToast('Demo only · Page reviewed'); }}><CheckCheck size={15} />{reviewed ? 'Reviewed' : 'Mark reviewed'}<span className="demo-inline">Demo</span></Button>
      </div>
      {showCopy && data && <Card className="copy-fallback"><label htmlFor="summary-text">Daily summary</label><textarea id="summary-text" readOnly value={summary(data)} onFocus={event => event.currentTarget.select()} /><Button variant="ghost" onClick={() => setShowCopy(false)}>Close</Button></Card>}
      {error ? <Card className="error-card" role="alert"><CircleAlert size={20} /><div><h3>Data unavailable</h3><p>Check the API connection</p></div><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button></Card> : !data ? <div className="bento" aria-label="Loading dashboard" aria-busy="true"><div className="skeleton skeleton-alert" />{[1, 2, 3].map(n => <div className="skeleton skeleton-kpi" key={n} />)}<div className="skeleton skeleton-chart" /></div> : <div className="bento">
        <Card className={cn('alert-card', flagged.length && 'alert-active')}>
          <div className="alert-top"><Badge tone={flagged.length ? 'red' : fullyAssessed ? 'green' : 'amber'}>{flagged.length ? <CircleAlert size={12} /> : fullyAssessed ? <Check size={12} /> : <TriangleAlert size={12} />}{flagged.length ? flagged.length + ' needs attention' : fullyAssessed ? 'All clear' : 'Missing data'}</Badge><span className="subtle mono">{data.report.windows ? shortDate(data.report.windows.current.from) + ' – ' + shortDate(data.report.windows.current.to) : 'No weekly data'}</span></div>
          {flagged.length ? flagged.map(service => <div className="alert-service" key={service.service}>
            <div className="alert-message"><h3>{service.service}<span className="subtle"> needs a look</span></h3><p>{[service.errorUp ? ratioLabel(service.previous.errorRate, service.current.errorRate, 'error rate') : '', service.latencyUp ? ratioLabel(service.previous.meanDailyP95, service.current.meanDailyP95, 'slower') : ''].filter(Boolean).join(' · ')}</p><span className="alert-detail">{percent(service.current.errorRate)} failing<span>·</span>{ms(service.current.meanDailyP95)} avg daily p95</span></div>
            <div className="alert-actions"><span className="demo-label">DEMO ACTIONS</span><div className="action-buttons"><Button variant="primary" onClick={() => demo(service.service, 'Escalated', 'Escalate')}><Send size={13} />Escalate<span className="action-desktop"> to owner</span></Button><Button onClick={() => demo(service.service, 'Ticket created', 'Create ticket for')}><Plus size={14} />Create ticket</Button><Button variant="ghost" onClick={() => demo(service.service, 'Snoozed today', 'Snooze')}><Timer size={14} />Snooze</Button></div></div>
            {tags[service.service]?.length > 0 && <div className="session-tags">{tags[service.service].map(tag => <Badge key={tag}><Check size={10} />{tag}</Badge>)}</div>}
          </div>) : <div className="healthy-message"><h3>{fullyAssessed ? selected ? selected + ' is healthy' : 'All services healthy' : 'No alerts. Coverage incomplete.'}</h3><p>{fullyAssessed ? 'No action needed' : 'Check data notes below'}</p></div>}
          {flagged.length > 0 && <div className="alert-footer"><span className="status-dot tone-red" />Owner review<span className="muted">Recent changes · Failed requests</span><span className="alert-footer-note">vs previous 7 days</span></div>}
        </Card>

        <div className="kpi-cell" key={'error-' + selected}><MetricCard title="Error rate" value={percent(errorRate)} delta={deltaLabel(previousError, errorRate, errorComparable)} note={number(requestCount) + ' requests · 7 days'} spark={<Sparkline data={data} name={selected || undefined} metric="error" aggregate={!selected} />} /></div>
        <div className="kpi-cell" key={'latency-' + selected}><MetricCard title={selected ? 'Avg daily p95' : 'Slowest avg daily p95'} value={ms(slowest?.current.meanDailyP95 ?? null)} delta={slowest ? deltaLabel(slowest.previous.meanDailyP95, slowest.current.meanDailyP95, slowest.latencyComparable, 'latency') : 'Missing data'} note={slowest?.service || 'No response times'} spark={<Sparkline data={data} name={slowest?.service} metric="latency" />} /></div>
        <div className="kpi-cell cost-kpi" key={'cost-' + selected}><MetricCard title="Total cost" value={money(cost)} delta={deltaLabel(costBefore, costAfter, costComparable, 'cost') + (dailyCost ? '/day' : '')} note={dailyCost ? '7-day total · Daily-average change' : 'Last 7 days'} spark={<Sparkline data={data} name={selected || undefined} metric="cost" aggregate={!selected} />}>
          {negative.length > 0 && <span className="info-warning" tabIndex={0} role="img" aria-label={negative.map(r => money(r.cost_usd) + ' · ' + shortDate(r.date) + ' · Credit or error').join('; ')} title={negative.map(r => money(r.cost_usd) + ' · ' + shortDate(r.date) + (current.includes(r) ? ' · Included' : ' · Outside this week')).join('; ')}><TriangleAlert size={12} /></span>}
        </MetricCard></div>

        <Card className="chart-card">
          <div className="chart-header"><div><h3>Performance</h3><p>{chartLabel}</p></div><div className="segmented" role="group" aria-label="Chart metric">{metrics.map((value, index) => <button key={value} ref={node => { metricRefs.current[index] = node; }} aria-pressed={metric === value} tabIndex={metric === value ? 0 : -1} onClick={() => setMetric(value)} onKeyDown={event => {
            if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? metrics.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + metrics.length) % metrics.length;
              setMetric(metrics[next]); metricRefs.current[next]?.focus();
            }
          }}>{value === 'error' ? 'Error' : value === 'latency' ? 'Latency' : 'Cost'}</button>)}</div></div>
          <div className="chart-body data-fade" key={selected + metric}><Suspense fallback={<div className="chart-loading skeleton" aria-label="Loading chart" />}>
            {!selected && <div className="change-section"><div className="section-caption"><span>{metric === 'latency' ? 'Avg daily p95' : metricNames[metric]} change</span><span>vs last week</span></div><Changes data={data} metric={metric} choose={choose} /></div>}
            <div className="section-caption trend-caption"><span>Daily {metric === 'error' ? 'error rate' : metric === 'latency' ? 'latency · p95' : 'cost'}</span><span>{calendar.length} days</span></div>
            <Trend data={data} selected={selected} metric={metric} /></Suspense>
          </div>
        </Card>

        <Card className="service-card">
          <div className="section-title"><div><h3>Services<span className="count">{data.services.length}</span></h3><p>Worst change first</p></div>{selected && <Button variant="ghost" onClick={() => choose('')}>View all<ExternalLink size={12} /></Button>}</div>
          <div className="service-list-head"><span>Service</span><span>{metric === 'latency' ? 'Avg daily p95' : metricNames[metric]}</span><span>Change</span><span>14 days</span><span /></div>
          <div className="service-list">{sorted.length ? sorted.map(entry => {
            const status = serviceStatus(entry.service);
            const rows = data.usage.records.filter(r => r.service === entry.service.service);
            const missing = calendar.filter(date => !rows.some(r => r.date === date));
            const missingTimes = rows.filter(r => r.p95_ms === null).length;
            const value = metric === 'error' ? entry.service.current.errorRate : metric === 'latency' ? entry.service.current.meanDailyP95 : entry.service.current.days ? entry.service.current.cost : null;
            return <button type="button" className={cn('service-row', selected === entry.service.service && 'selected')} key={entry.service.service} onClick={() => choose(entry.service.service)} aria-label={'Filter ' + entry.service.service + ', ' + status.label + ', ' + (metric === 'latency' ? 'average daily p95' : metricNames[metric]) + ' ' + formatValue(metric, value) + ', change ' + deltaLabel(entry.before, entry.after, entry.valid, metric) + (entry.daily ? ' per recorded day' : '') + ' vs last week'} title={missing.length ? 'Missing ' + missing.map(shortDate).join(', ') : missingTimes ? missingTimes + ' response time missing' : undefined}>
              <span className="service-name"><i className={'status-dot tone-' + status.tone} /><span>{entry.service.service}{(missing.length > 0 || missingTimes > 0) && <small>{missing.length ? 'Missing ' + missing.map(shortDate).join(', ') : 'Response time missing'}</small>}</span></span>
              <span className="service-value mono">{formatValue(metric, value)}</span>
              <span className="service-delta mono">{deltaLabel(entry.before, entry.after, entry.valid, metric)}{entry.daily ? '/day' : ''}</span>
              <Sparkline data={data} name={entry.service.service} metric={metric} /><ChevronRight size={12} />
            </button>;
          }) : <div className="empty-state">No service data</div>}</div>
          <div className="service-legend"><span><i className="status-dot tone-red" />Needs attention</span><span><i className="status-dot tone-green" />Healthy</span><span><i className="status-dot tone-amber" />Missing data</span></div>
        </Card>

        <Card className="issues-card" id="data-issues">
          <div className="issues-heading"><div><h3><TriangleAlert size={14} />Data notes<Badge>{visibleIssues.length}</Badge></h3><p>{excluded.length} {excluded.length === 1 ? 'row' : 'rows'} excluded · Full period</p></div>{hiddenIssues > 0 && <Button variant="ghost" onClick={() => setShowAllIssues(true)}>{hiddenIssues} more · Show all<ChevronDown size={12} /></Button>}</div>
          {excluded.length > 0 && <div className="exclusion-strip">{[...new Set(excluded.map(item => item.reason))].map(reason => {
            const group = excluded.filter(item => item.reason === reason);
            const count = (field: 'requests' | 'cost') => group.every(item => item[field] !== null) ? group.reduce((sum, item) => sum + item[field]!, 0) : null;
            return <a href="#issue-details" key={reason}>{group.length} {reason === 'unresolved-service' ? 'unresolved' : reason}<span>{count('requests') === null ? 'Unknown requests' : number(count('requests')!) + ' requests'} · {money(count('cost'))}</span></a>;
          })}</div>}
          <details id="issue-details"><summary>View notes<ChevronDown size={13} /></summary><div className="issue-list">{visibleIssues.length ? visibleIssues.map((issue, index) => <div className="issue-row" key={issue.sourceRow + issue.code + index}><span className="mono issue-source">#{issue.sourceRow}</span><div><b>{issue.service || 'Unknown service'}</b><span>{issueNames[issue.code] || issue.code} · {issueNote(issue.code, issue.message)}</span></div><time>{shortDate(issue.date)}</time></div>) : <p className="empty-state">No data notes</p>}</div></details>
        </Card>
      </div>}
      <footer className="page-footer"><span><span className="footer-dot" />Local workspace<span className="footer-divider">/</span>Daily service review</span><span>USD · Latest 7 dataset days<span className="footer-divider">/</span><button onClick={() => setPalette(true)}><CommandIcon size={11} />K to jump</button></span></footer>
    </main>

    <dialog ref={paletteRef} className="command-dialog" onCancel={event => { event.preventDefault(); setPalette(false); }} onClick={event => { if (event.target === event.currentTarget) setPalette(false); }} aria-labelledby="command-title">
      <h2 id="command-title" className="sr-only">Jump to service</h2>
      <Command label="Jump to service"><div className="command-search"><Search size={17} /><Command.Input placeholder="Jump to service…" value={query} onValueChange={setQuery} autoFocus /><Button variant="ghost" className="icon-button" aria-label="Close service search" onClick={() => setPalette(false)}><X size={15} /></Button></div>
        <Command.List><Command.Empty>No services found</Command.Empty><Command.Group heading="Services"><Command.Item value="All services" onSelect={() => choose('')}><Layers3 size={14} />All services{!selected && <Check size={13} />}</Command.Item>{data?.services.map(service => <Command.Item key={service} value={service} onSelect={() => choose(service)}><i className={'status-dot tone-' + serviceStatus(data.report.services.find(s => s.service === service)).tone} />{service}{selected === service && <Check size={13} />}</Command.Item>)}</Command.Group></Command.List>
        <div className="command-footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Select</span><span><kbd>esc</kbd> Close</span></div>
      </Command>
    </dialog>
    <div className={cn('toast', toast && 'toast-visible')} role="status" aria-live="polite">{toast && <><Check size={14} /><span>{toast}</span><button onClick={() => setToast('')} aria-label="Dismiss notification"><X size={13} /></button></>}</div>
  </div>;
}
