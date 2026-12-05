# Service Pulse

A morning operations dashboard for the eight services in the supplied October 2026 dataset. Start with the morning signal, select the service it identifies, then inspect the daily error rate and affected request volume.

## Run

With Node.js 20 or newer, run `npm start` from this directory. Open http://127.0.0.1:3000. There are no dependencies to install, external requests, or credentials to configure. Set `PORT` to choose a different port.

Run `npm test` for the normalization, aggregation, HTTP and filter checks.

**Netlify:** the repo deploys as-is. `netlify.toml` publishes the static page, and `netlify/functions/usage.mjs` serves `/api/usage` using the same `query()` from `usage.js` as the local server.

## Using the page

- **The headline** is the morning finding in one sentence: the service whose error rate rose most week over week, with the change and an estimate of extra failed requests (rate change × last week's traffic). One button focuses the page on it. Notes beside it list the worst overall rate, the biggest improvement, services that can't be compared, and missing data.
- **The heatmap** shows every service × day in the selection, coloured by error rate, with missing or unusable days hatched. Click a row (or use the service menu) to focus the totals and chart on that service; click again or press Esc to go back. Type in the search box (or press `/`) to narrow rows.
- **The chart** shows daily error rate over request volume, with the last 7 days shaded. Hover, or focus it and use the arrow keys, to read each day.
- **Period**: 7 days, 14 days, all 30, or any From/To range. Filters are kept in the URL, so a link reproduces the view.

## Reading the overview

- Total requests measures traffic represented by the available rows. Error rate is total errors divided by total requests from rows containing both values. This weights each request equally across services.
- Recorded cost sums available nonnegative USD amounts in integer cents. Missing values have no contribution. When all values are missing, the dashboard shows a dash.
- The morning signal compares the final seven calendar days of the selection with the preceding seven. It ranks increases in percentage points and requires seven reported days with valid traffic metrics in each week. The service table also shows the selected period's overall rate, so a persistent issue remains visible even when its rate is stable.
- Dates are inclusive and relative to the supplied snapshot. On October 30, search shows the largest comparable weekly increase, about 1.85 percentage points. The chart and table respond to the same service and period filters.

## What happened to the source data

The original 241 rows are preserved in `service-usage.json`. The API cleans a copy in memory, using calendar date, normalized service name, and region as the reporting key.

- October 12 has two identical payments-api records. One is retained.
- October 19 contains two different records that normalize to payments-api in the same region. Both are quarantined because the source does not establish which is correct. Web-gateway also has no record that day. The dashboard reports two missing service-days.
- The October 9 search cost is negative. I treated it as unknown pending confirmation of whether the source supports credits. Traffic and error counts still contribute.
- Two daily p95 values are null. They remain unknown. Daily percentiles cannot be combined into a fleet percentile from these aggregates.
- The resulting 238 usable rows account for 44,133,921 requests, 167,073 errors and $16,616.27 in known cost. Expand Data quality for notes scoped to the current filters.

## Implementation

`server.js` serves static files and `GET /api/usage`. Optional query parameters are `service`, `start`, and `end`, for example `/api/usage?service=search&start=2026-10-17&end=2026-10-30`. Invalid service names and out-of-bounds or reversed dates return HTTP 400.

`usage.js` owns normalization and aggregation. Each service in the response also carries its daily rates (`days`), which feed the heatmap. When a service is focused, the browser makes two requests: all services for the heatmap and headline, one service for the totals and chart. Node's built-in test runner exercises the data rules and an actual listening HTTP server.

## One thing I would change

The headline now estimates excess failed requests, but it still ranks regressions by percentage-point change. I would rank by that excess-request estimate instead, so a modest rise on a high-traffic service can outrank a steep rise on a small one. I would also add p95 latency to the heatmap as a second view, since latency regressions are currently invisible on the page.
