export interface UsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

export interface CleanRecord extends UsageRecord {
  sourceRow: number;
}

export interface DataIssue {
  code: 'duplicate' | 'unresolved-service' | 'negative-cost' | 'missing-latency' | 'conflict' | 'invalid' | 'out-of-order';
  sourceRow: number;
  date: string;
  service: string;
  message: string;
}

export interface CleanResult {
  records: CleanRecord[];
  unresolvedRecords: CleanRecord[];
  issues: DataIssue[];
}

export const services = new Set([
  'auth-api', 'payments-api', 'search', 'notifications',
  'reports', 'media-resize', 'web-gateway', 'ledger',
]);

function validationError(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'Expected a record object.';
  const r = value as Record<string, unknown>;
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return 'Date must use YYYY-MM-DD.';
  const parsed = new Date(r.date);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== r.date) return 'Date must be a valid calendar date.';
  if (typeof r.service !== 'string' || !r.service.trim()) return 'Service must be a nonempty string.';
  if (typeof r.region !== 'string' || !r.region.trim()) return 'Region must be a nonempty string.';
  for (const field of ['requests', 'errors'] as const) {
    if (!Number.isSafeInteger(r[field]) || (r[field] as number) < 0) {
      return `${field} must be a nonnegative safe integer.`;
    }
  }
  if ((r.errors as number) > (r.requests as number)) return 'Errors cannot exceed requests.';
  if (typeof r.cost_usd !== 'number' || !Number.isFinite(r.cost_usd)) return 'Cost must be a finite number.';
  if (r.p95_ms !== null && (typeof r.p95_ms !== 'number' || !Number.isFinite(r.p95_ms) || r.p95_ms < 0)) {
    return 'Latency must be null or a finite nonnegative number.';
  }
}

function isUsageRecord(value: unknown): value is UsageRecord {
  return validationError(value) === undefined;
}

/** Keeps source values intact and returns explicit issues for the UI and API. */
export function cleanUsage(input: readonly unknown[]): CleanResult {
  const records: CleanRecord[] = [];
  const unresolvedRecords: CleanRecord[] = [];
  const issues: DataIssue[] = [];
  const seen = new Map<string, number>();

  const accepted = new Map<string, { sourceRow: number }>();
  let latestDate = '';
  const presentByDate = new Map<string, Set<string>>();
  for (const record of input) {
    if (isUsageRecord(record) && services.has(record.service)) {
      const present = presentByDate.get(record.date) ?? new Set<string>();
      present.add(record.service);
      presentByDate.set(record.date, present);
    }
  }

  input.forEach((record, index) => {
    if (!isUsageRecord(record)) {
      const raw = record as Partial<UsageRecord> | null;
      issues.push({
        code: 'invalid', sourceRow: index + 1,
        date: typeof raw?.date === 'string' ? raw.date : '',
        service: typeof raw?.service === 'string' ? raw.service : '',
        message: `${validationError(record)} Excluded from calculations.`,
      });
      return;
    }
    const sourceRow = index + 1;
    const issue = (code: DataIssue['code'], message: string) => {
      issues.push({ code, sourceRow, date: record.date, service: record.service, message });
    };
    if (record.date < latestDate) {
      issue('out-of-order', 'Date precedes an earlier source row; records sorted before calculations.');
    }
    latestDate = record.date > latestDate ? record.date : latestDate;
    // Include every field so conflicting measurements are never silently deduplicated.
    const identity = JSON.stringify([
      record.date, record.service, record.region, record.requests,
      record.errors, record.p95_ms, record.cost_usd,
    ]);
    const originalRow = seen.get(identity);
    if (originalRow !== undefined) {
      issue('duplicate', `Exact duplicate of row ${originalRow}; excluded from calculations.`);
      return;
    }
    seen.set(identity, sourceRow);
    const key = JSON.stringify([record.date, record.service]);
    const earlier = accepted.get(key);
    if (earlier) {
      issue('conflict', `Conflicts with row ${earlier.sourceRow} for the same date and service; later row excluded.`);
      return;
    }
    accepted.set(key, { sourceRow });

    if (record.p95_ms === null) {
      issue('missing-latency', 'Latency unavailable; other source measurements preserved. Only resolved services enter calculations.');
    }
    if (record.cost_usd < 0) {
      issue('negative-cost', 'Signed source cost preserved; this may be a credit or a data error. Only resolved services enter calculations.');
    }
    const sourcedRecord = { ...record, sourceRow };
    if (!services.has(record.service)) {
      const missing = [...services].filter(service => !presentByDate.get(record.date)?.has(service));
      const hint = missing.length === 1 ? ` Probably ${missing[0]}, the only known service missing on this date.` : '';
      issue('unresolved-service', `Service identity unresolved; excluded from calculations.${hint}`);
      unresolvedRecords.push(sourcedRecord);
      return;
    }
    records.push(sourcedRecord);
  });

  records.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  return { records, unresolvedRecords, issues };
}
