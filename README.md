# Service usage dashboard

Data preparation and the Express API are implemented. The page is pending.

## Run and verify

Use Node.js 22 or later. Run `npm install && npm start` to start the API on port 3000. Set `PORT` to an integer from 1 through 65535 to override it. Run `npm test` for tests and `npm run typecheck` for TypeScript checking.

- `GET /api/services` returns the eight known service names.
- `GET /api/usage` returns `{ meta: { count, from, to }, records }`. Metadata describes the filtered records, with null dates when empty. Optional `?service=search` filters them. Unknown or repeated service parameters return HTTP 400.
- `GET /api/issues` returns all issues and unresolved records. Issues stay global so service filtering cannot hide unresolved identities.

## Data handling

The original dataset is preserved in `data/service-usage.json`. Row references use 1-based positions in its JSON array. `src/cleanUsage.ts` returns sorted records, unresolved records, and explicit issues for the API and page.

- Row 91 duplicates row 90 exactly and is excluded, removing 92,895 duplicate requests, 280 errors, and $92.04.
- Row 152 has the name `Payments-API`. Its identity remains unresolved. It is probably `web-gateway`, given its measurements and the missing gateway record on October 19. It is excluded from calculations and retained separately with its original values. The page must show this issue and leave the gateway date as a gap.
- Row 67 has search cost of -$130.28. The signed amount is retained. The page must flag this next to the search cost total and in the issues panel.
- Rows 38 and 114 have missing latency. Their other measurements are retained. Latency must appear unavailable, with chart gaps rather than zeroes.
- Rows with invalid calendar dates or nonfinite measurements, fractional, unsafe, or negative request/error counts, errors exceeding requests, or negative latency are excluded with an invalid issue. Missing latency and signed negative cost are allowed.
- For conflicting rows sharing date and service, the first valid row wins and later rows are excluded with a conflict issue. This assumes one daily record per service across the dataset.
- Records are sorted by date and service. Source row numbers remain attached so the out-of-order records around rows 201–204 are traceable.
- Each source row earlier than the latest preceding valid date gets an out-of-order issue. In the supplied dataset this identifies row 204.
- Unknown service names are retained as unresolved records. A probable-service hint appears only when exactly one known service is missing on that date. Names are never automatically lowercased or reassigned.

## Remaining implementation

1. Add the service filter, error rate, latest daily p95, recorded cost, and visible data issues.
2. Display the implemented deterioration comparison as an alert-first callout.
3. Smoke-test the full page. The deterioration tests include a check that search is flagged.

Drop optional date-range filtering and search first if time runs short. Keep deterioration detection.

One future improvement would be upstream service identifiers and measurement validation, so unresolved names can be reconciled at their source.

## Deterioration rules

`GET /api/summary` returns deterioration comparisons and accepts the same service filter. Windows are anchored to the latest valid dataset date, including when filtering a service. They contain seven calendar days each.

Error rates use total errors divided by total requests. Flag an increase of at least 50% relative and 0.2 percentage points absolute. Latency uses the arithmetic mean of daily p95 values, flagged at increases of at least 50% and 100 ms. This is a summary of daily percentiles. A request-level seven-day p95 cannot be reconstructed.

Both windows require seven observed dates for error comparisons, and seven latency observations for latency comparisons. Missing coverage makes the comparison unavailable. Zero requests makes the error rate unavailable. A zero baseline can trigger on the absolute threshold. Thresholds are initial operational assumptions and should eventually reflect service SLOs.
