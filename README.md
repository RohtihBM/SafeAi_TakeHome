# Service usage dashboard

A morning health page for an ops lead looking after eight services. It shows what got worse this week, how bad it is, and what was wrong with the data.

## Run it

Needs Node 22.12+.

```
npm install && npm start
```

Open http://localhost:3000. `npm start` builds the React frontend and starts the Express API on the same port. Run the tests with `npm test`.

## What's on the page

- **Alert at the top.** It names any service that got worse this week compared with last week. On this data that's only search: errors went from 0.84% to 2.70% (3.2x) and average daily p95 from 331 ms to 1,059 ms (3.2x).
- **Three numbers** for the last 7 days, each with its change from the week before:
  - **Error rate** (errors ÷ requests) tells you whether to escalate to a service owner.
  - **p95 latency** tells you whether to look into slowness.
  - **Cost** tells you whether to look into spend.
- **Service filter and list**, sorted worst first. Clicking a service filters the page.
- **Charts.** Error, latency and cost changes across services, plus 30-day trends for a single service. Missing days are drawn as labelled gaps, never as zero.
- **Demo actions** (escalate, ticket, snooze, mark reviewed) and a "Copy daily summary" button. The actions are demo only: they don't call anything outside the page.

## The data and what I did

| Issue | What it would break | What I did |
|---|---|---|
| Row 91 duplicates row 90 (payments-api, Oct 12) | Adds 92,895 requests and $92.04 that didn't happen | Dropped it and listed it in data notes |
| Row 152 is named `Payments-API` (Oct 19) | Oct 19 already has payments-api and is missing web-gateway, so lowercasing would put about 588k requests in the wrong service | Left it out of calculations and marked it "unresolved, probably web-gateway". Web-gateway shows a gap that day |
| Row 67 has search cost of -$130.28 | Could be a credit or an error. I can't tell which | Kept the value as it is and showed a warning next to search's cost |
| Rows 38 and 114 have no p95 | Treating null as 0 would make those days look fast | Kept the rest of each row. Latency shows as missing |
| Row 204 (Oct 25) comes after Oct 26 rows | "Last 7 rows" would pick the wrong days | Sorted by date and kept the original row numbers |
| Web-gateway has 6 days in the previous week | Weekly totals would make it look about 23% pricier when it's about 5% per day | Cost compares per-day averages. Error and latency comparisons need 7 full days, so web-gateway shows "no comparison" rather than "healthy" |

## "Getting worse" rule

The rule compares the last 7 days (Oct 24–30) with the 7 days before (Oct 17–23). A service is flagged if either of these holds:
- its error rate rises 50% or more **and** by at least 0.2 percentage points
- its average daily p95 rises 50% or more **and** by at least 100 ms

The absolute minimums stop tiny services from being flagged over small changes. A true weekly p95 can't be rebuilt from daily p95 values, so I use the average of the daily values.

## Tests

`npm test` runs 15 tests. They cover:
- the cleaning rules: duplicates, conflicts, invalid rows, out-of-order rows, unresolved names, signed cost
- the deterioration rule: search is flagged, auth-api isn't, web-gateway has no comparison, and zero baselines and gaps are handled
- the API: the filter, the 400 response on a bad service, and the issues endpoint
- port validation

The React UI was checked by hand: in the browser at 1440, 768 and 390 px in both themes, and against my own calculation of the numbers from the raw JSON.

## How I used Codex

I asked Codex to profile the data and propose a plan before writing code, then built it in small steps with a reviewer agent checking each one. Places where I changed its direction:
- It wanted to cut the "getting worse" alert first if time ran short. I kept it, because it's the main thing an ops lead needs.
- Its cleaning code put a "probably web-gateway" hint on any unknown service. I had it work the hint out from which service is missing that day.
- Its first metric cards used 30-day averages, which made search look fine (1.14%). I switched them to this week against last week.
- Its first charts drew all 8 services on one chart and were unreadable. I replaced them with one bar chart of changes and single-service trend charts.

## Where I stopped

I didn't build the date range filter or search. I went over the hour on purpose to polish the UI, since I'm applying for a frontend role. React component tests are also missing.

## What I'd change

The thresholds are fixed values. With more time I'd base them on each service's own history, so a noisy service like reports doesn't raise false alerts and a stable one like web-gateway gets flagged earlier.
