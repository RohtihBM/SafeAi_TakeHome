import { useMemo } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ArrowUpRight } from 'lucide-react';
import {
  type Dataset, type Metric, dailyValue, dates, formatValue, missingReason,
  money, shortDate, sortedServices,
} from './model';

const accent = 'var(--accent)';
const muted = 'var(--chart-muted)';
interface TrendRow {
  index: number;
  date: string;
  values: Record<string, number | null>;
  bridges: Record<string, number | null>;
  missing: string[];
}
function trendRows(data: Dataset, names: string[], metric: Metric, calendar: string[]) {
  const rows: TrendRow[] = calendar.map((date, index) => ({
    date, index, values: Object.fromEntries(names.map(name => [name, dailyValue(data.usage.records.find(r => r.service === name && r.date === date), metric)])),
    bridges: {}, missing: [],
  }));
  for (const name of names) {
    let previous = -1;
    rows.forEach((row, index) => {
      const value = row.values[name];
      if (value === null) {
        row.missing.push(missingReason(data, name, row.date, metric));
      } else {
        if (previous >= 0 && index - previous > 1) {
          const before = rows[previous].values[name]!;
          for (let i = previous; i <= index; i++) rows[i].bridges[name] = before + (value - before) * (i - previous) / (index - previous);
        }
        previous = index;
      }
    });
  }
  return rows;
}

export function Sparkline({ data, name, metric, aggregate = false }: { data: Dataset; name?: string; metric: Metric; aggregate?: boolean }) {
  const calendar = data.report.windows ? dates(data.report.windows.previous.from, data.report.windows.current.to) : [];
  const values = calendar.map(date => {
    const rows = data.usage.records.filter(r => r.date === date && (!name || r.service === name));
    let value: number | null = null;
    if (aggregate && rows.length === data.services.length) {
      const requests = rows.reduce((s, r) => s + r.requests, 0);
      value = metric === 'cost' ? rows.reduce((s, r) => s + r.cost_usd, 0) : requests ? rows.reduce((s, r) => s + r.errors, 0) / requests : null;
    } else if (!aggregate) value = dailyValue(rows[0], metric);
    return { index: calendar.indexOf(date), value };
  });
  return <div className="sparkline" aria-label="Daily trend, this week and last week" role="img">
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <LineChart data={values} margin={{ top: 4, bottom: 3, left: 0, right: 0 }}>
        <XAxis dataKey="index" hide type="number" domain={[0, Math.max(1, values.length - 1)]} />
        <YAxis hide domain={['auto', 'auto']} />
        <Line dataKey="value" stroke={accent} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  </div>;
}

export function Changes({ data, metric, choose }: { data: Dataset; metric: Metric; choose: (service: string) => void }) {
  const entries = sortedServices(data, metric).map(entry => ({
    name: entry.service.service,
    value: entry.ratio === null ? null : entry.ratio * 100,
    daily: entry.daily,
    label: entry.ratio === null ? entry.valid && entry.before !== null && entry.after !== null ?
      metric === 'cost' ? money(entry.after - entry.before) + ' change' : 'Up from zero' : 'No comparison' :
      (entry.ratio === 0 ? '0%' : (entry.ratio > 0 ? '+' : '−') + (Math.abs(entry.ratio * 100) < 0.1 ? '<0.1' : Math.abs(entry.ratio * 100).toFixed(1)) + '%'),
  }));
  if (!entries.length) return <div className="empty-state">No comparison data</div>;
  return <div className="changes-chart" aria-label="Weekly changes. Select a service below to filter.">
    <ResponsiveContainer width="100%" height={entries.length * 34 + 38} minWidth={0}>
      <BarChart data={entries} layout="vertical" margin={{ left: 0, right: 12, top: 4, bottom: 4 }} barSize={9}>
        <XAxis type="number" tickFormatter={value => value + '%'} tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" width={108} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
        <ReferenceLine x={0} stroke="var(--border)" />
        <Tooltip cursor={{ fill: 'var(--hover)' }} content={({ active, label }) => {
          const row = entries.find(entry => entry.name === label);
          return active && row ? <div className="chart-tooltip"><b>{row.name}</b><span>{row.label}{row.daily ? ' · Cost/day' : ''}</span><small>Click to filter</small></div> : null;
        }} />
        <Bar dataKey="value" radius={[3, 3, 3, 3]} isAnimationActive={false} onClick={entry => { if (typeof entry.name === 'string') choose(entry.name); }} cursor="pointer">
          {entries.map(entry => <Cell key={entry.name} fill={accent} fillOpacity={entry.value !== null && entry.value > 0 ? 0.85 : 0.32} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
    <div className="comparison-values" aria-hidden="true" style={{ height: entries.length * 34 }}>{entries.map(entry => <span key={entry.name}>{entry.label}{entry.daily ? '/day' : ''}</span>)}</div>
    <p className="micro-note">{metric === 'cost' ? 'Missing dates → cost/day' : 'Change vs last week'} <ArrowUpRight size={12} /> Higher = worse</p>
  </div>;
}

export function Trend({ data, selected, metric }: { data: Dataset; selected: string; metric: Metric }) {
  const calendar = useMemo(() => dates(data.usage.meta.from, data.usage.meta.to), [data]);
  const names = selected ? [selected] : data.services;
  const rows = useMemo(() => trendRows(data, selected ? [selected] : data.services, metric, calendar), [data, selected, metric, calendar]);
  const missing = rows.filter(row => row.missing.length);
  const values = rows.flatMap(row => Object.values(row.values).filter((n): n is number => n !== null));
  const maximum = Math.max(0, ...values) * 1.12 || 1;
  const minimum = Math.min(0, ...values) * 1.12;
  const ticks = calendar.map((_, index) => index).filter(index => index % 5 === 0 || index === calendar.length - 1);
  const weekStart = calendar.findIndex(date => date === data.report.windows?.current.from);
  const emphasized = selected ? [selected] : data.report.services.filter(service => service.flagged).map(service => service.service);
  const ordered = [...names].sort((a, b) => Number(emphasized.includes(a)) - Number(emphasized.includes(b)));
  if (!rows.length) return <div className="empty-state">No daily data</div>;
  return <>
    <div className="trend-chart" role="img" aria-label={metric + ' daily trend. Grey bands mark missing data. Dashed segments are unmeasured.'}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart data={rows} margin={{ top: 26, right: 12, left: 4, bottom: 5 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
          <XAxis type="number" dataKey="index" domain={[0, Math.max(1, rows.length - 1)]} ticks={ticks} tickFormatter={index => calendar[index] ? shortDate(calendar[index]) : ''} tick={{ fill: 'var(--muted)', fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={0} />
          <YAxis width={52} domain={[minimum, maximum]} tickCount={3} tickFormatter={value => metric === 'error' ? (value * 100).toFixed(1) + '%' : (metric === 'cost' ? '$' : '') + (Math.abs(value) >= 1000 ? (value / 1000).toFixed(1) + 'k' : String(Math.round(value))) + (metric === 'latency' ? ' ms' : '')} tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} label={{ value: metric === 'error' ? '%' : metric === 'latency' ? 'ms' : 'USD', position: 'insideTopLeft', offset: -18, fill: 'var(--muted)', fontSize: 10 }} />
          {weekStart >= 0 && <ReferenceArea x1={weekStart} x2={rows.length - 1} fill="var(--accent)" fillOpacity={0.04} strokeOpacity={0} />}
          {missing.map(row => <ReferenceArea key={row.date} x1={Math.max(0, row.index - 0.45)} x2={Math.min(rows.length - 1, row.index + 0.45)} strokeOpacity={0} shape={props => {
            const box = props as { x: number; y: number; width: number; height: number };
            return <g tabIndex={0} role="img" aria-label={shortDate(row.date) + ' · ' + row.missing.join('; ')} className="gap-band">
              <title>{shortDate(row.date) + ' · ' + row.missing.join('; ')}</title>
              <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="var(--muted)" fillOpacity={0.12} />
              {!rows[row.index - 1]?.missing.length && <text x={box.x + box.width / 2} y={box.y - 9} textAnchor="middle" fill="var(--muted)" fontSize={9}>No data</text>}
            </g>;
          }} />)}
          <Tooltip cursor={{ stroke: 'var(--muted)', strokeWidth: 1, strokeDasharray: '3 3' }} content={({ active, label }) => {
            const row = rows[Number(label)];
            return active && row ? <div className="chart-tooltip"><b>{shortDate(row.date)}</b>
              {names.map(name => <span key={name}><i className={emphasized.includes(name) ? 'legend-dot accent' : 'legend-dot'} />{name}<em>{formatValue(metric, row.values[name])}</em></span>)}
              {row.missing.map(reason => <small key={reason}>No data · {reason}</small>)}
            </div> : null;
          }} />
          {ordered.map(name => <Line key={name + '-bridge'} dataKey={(row: TrendRow) => row.bridges[name] ?? null} stroke={emphasized.includes(name) ? accent : muted} strokeWidth={1} strokeDasharray="3 4" dot={false} activeDot={false} isAnimationActive={false} connectNulls={false} tooltipType="none" />)}
          {ordered.map(name => <Line key={name} name={name} dataKey={(row: TrendRow) => row.values[name]} stroke={emphasized.includes(name) ? accent : muted} strokeWidth={emphasized.includes(name) ? 2 : 1} strokeOpacity={emphasized.includes(name) ? 1 : 0.55} dot={false} activeDot={{ r: 3, strokeWidth: 2, stroke: 'var(--card)' }} isAnimationActive={false} connectNulls={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
    {missing.length > 0 && <p className="gap-note">{missing.length} {missing.length === 1 ? 'day' : 'days'} missing · {missing.map(row => shortDate(row.date)).join(', ')}<span>Dashed = unmeasured</span></p>}
    <div className="chart-legend">{ordered.map(name => <span key={name}><i className={emphasized.includes(name) ? 'legend-dot accent' : 'legend-dot'} />{name}</span>)}<span className="week-key">Shaded = last 7 days</span></div>
  </>;
}
