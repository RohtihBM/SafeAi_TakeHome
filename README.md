# Service usage dashboard

A local operations dashboard with a service filter, deterioration callouts, three decision metrics, and an explicit data-issues panel.

## Run and verify

Use Node.js 22 or later. Run `npm install && npm start` then open http://localhost:3000. The API and page share port 3000. Set `PORT` to an integer from 1 through 65535 to override it. Run `npm test` for tests and `npm run typecheck` for TypeScript checking.

- `GET /api/services` returns the eight known service names.
- `GET /api/usage` returns `{ meta: { count, from, to }, records }`. Metadata describes the filtered records, with null dates when empty. Optional `?service=search` filters them. Unknown or repeated service parameters return HTTP 400.
- `GET /api/issues` returns all issues and unresolved records. The API returns all issues and exclusion sizes. The page scopes them to the selected service plus unresolved identities, with a show-all link.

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

## Page and scope

The page opens with deterioration alerts and multipliers. Cards and the worst-first service table use the latest seven dataset days and compare with the preceding seven. All-service error rate is request-weighted across services. The latency card follows the service with the highest current mean daily p95 and compares that same service in both windows. It never combines service percentiles. Cost sums signed daily amounts. Incomplete windows show available values with unavailable comparisons.

Cards include 14-day sparklines. SVG charts show daily error rate and daily p95 for the recorded period, with flagged services in red and the last seven days shaded. Missing dates, zero-request error rates, and null latency break solid lines. Grey bands marked “No data” show missing dates, with date-and-reason tooltips and conditional notes under each chart. Thin dashed bridges connect surrounding measured values without adding points or replacing missing values with zero. Adjacent missing dates share one label and retain separate date tooltips. Axes show dates every five days plus the final date, with percentage and millisecond units. Filtering shows only the selected service. Status badges distinguish deterioration, stable complete comparisons, and incomplete comparisons. Missing-data notes appear in the issues section and affected table rows. If either comparison window lacks dates, cost and request changes use per-observed-day averages in both windows. For all services, these per-service averages are summed. No observed days in either window makes the comparison unavailable. Weekly card totals remain recorded sums. Error-rate and latency comparison rules are unchanged. Negative-cost tooltips state whether the signed amount falls inside the current total.

The original source and all issues remain accessible. Service filtering shows matching issues plus unresolved identities; a link reveals other services’ issues. Exclusion links near the totals disclose row counts, request volumes, and signed costs across the full source period. Invalid measurements are labeled unavailable. Negative costs appear beside the cost total and service cost, and unresolved records stay excluded. There is no date range filter or text search.

One future improvement would be upstream service identifiers and measurement validation, so unresolved names can be reconciled at their source.

## Deterioration rules

`GET /api/summary` returns deterioration comparisons and accepts the same service filter. Windows are anchored to the latest valid dataset date, including when filtering a service. They contain seven calendar days each.

Error rates use total errors divided by total requests. Flag an increase of at least 50% relative and 0.2 percentage points absolute. Latency uses the arithmetic mean of daily p95 values, flagged at increases of at least 50% and 100 ms. This is a summary of daily percentiles. A request-level seven-day p95 cannot be reconstructed.

Both windows require seven observed dates for error comparisons, and seven latency observations for latency comparisons. Missing coverage makes the comparison unavailable. Zero requests makes the error rate unavailable. A zero baseline can trigger on the absolute threshold. Thresholds are initial operational assumptions and should eventually reflect service SLOs.

## Daily review

The opening panel names services that need attention, explains how much worse they are, and suggests asking the owner to investigate. Failure changes compare the share of requests failing, so changing traffic does not become a false claim about failed-request counts. A green healthy state requires complete weekly comparisons. Missing data remains distinct.

Escalation, ticket creation, snoozing, and page review are clearly labeled demos. They only update this page's memory and a toast, with no requests to external systems. Tags survive service-filter changes and reset on reload. Snoozing adds a demo tag and keeps the underlying problem visible.

Copy daily summary copies a global report regardless of the service filter. It includes the dataset date, affected services, healthy and missing-data counts, a next step, and data notes. If clipboard access fails, the report appears as selectable text. Toasts are announced to screen readers, controls show keyboard focus, and table containers can be focused and scrolled with the keyboard.

## Change comparison

The all-services view includes a metric switcher for Error rate, Latency (p95), and Cost. It defaults to Error rate, retains the choice across service filters, and sorts changes from largest increase to largest decrease. Radio buttons support Tab and arrow keys. Bars show relative percentage change from last week. Missing comparisons have no bar. Zero-to-positive baselines are listed first as “Up from zero”, without an invented percentage. Cost uses daily averages when either week lacks dates. Credit baselines show dollar changes without a percentage bar and sort after percentage-comparable changes.
