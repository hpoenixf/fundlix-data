# Fundlix Data MCP server

`@fundlix/data` includes an optional stdio MCP server in the same package. It uses newline-delimited JSON-RPC over stdin and stdout, has no MCP SDK runtime dependency, and makes no network requests by default. The library remains usable without starting the server.

CPI-U and bound history cursors are available from 1.6.0; runnable dated examples in the bundled catalog require 1.6.2 or later. Install `npm install --save-exact --ignore-scripts @fundlix/data@1.8.0` in your client project. To test the release before it is on npm, run `npm ci --ignore-scripts` and `npm run build` in this checkout, then point the client at `node` and the absolute path to `dist/mcp-cli.mjs`. Alternatively, run `npm pack` and install the resulting tarball locally.

**Connect the installed package from any workspace.** In the directory where you installed the package, print the two absolute paths:

```sh
node -p "process.execPath"
node -p "require('node:fs').realpathSync('node_modules/@fundlix/data/dist/mcp-cli.mjs')"
```

Set the host's `command` to the first path and the sole `args` entry to the second. Substitute the actual paths; keep each path as one string, even if it contains spaces:

```json
{
  "command": "/absolute/path/to/node",
  "args": ["/absolute/path/to/node_modules/@fundlix/data/dist/mcp-cli.mjs"]
}
```

This starts the installed version without running npm or depending on the host's working directory. If you move the installation or change Node versions, resolve the paths again. When the host always starts in the installation project, `npx --no-install fundlix-data-mcp` is also a shortcut. With an unrelated working directory and a cold offline cache, that shortcut can fail before MCP starts even though the package is installed elsewhere. A registration entry alone is not proof: open a fresh client session and list tools; the default server should expose `list_data`, `describe_data`, and `query_data`.

The existing `fundlix-data` CLI can also start this server with `fundlix-data --mcp-server`. No key or environment variable is required. The server advertises only read-only tools. For negotiated MCP 2025-03-26, all three descriptors explicitly set `readOnlyHint: true`. Catalog and descriptor reads have `openWorldHint: false`; `query_data` is also closed by default but advertises `openWorldHint: true` when SOFR or CPI-U is explicitly enabled. These are descriptive [MCP tool annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/), not authorization or a client approval override. Older 2024-11-05 clients keep the original descriptor shape.

Version 1.7.0 also provides `fundlix-data-mcp --help` and `fundlix-data --mcp-server --help`. Initialization reports the actual session mode: live SOFR and CPI-U each remain disabled unless explicitly enabled. Discovering capabilities sends no provider request and does not grant access.

In a `tools/call` request, clients may attach an optional MCP `params._meta` object, such as a progress token. The server ignores it; it does not stream progress or widen the validated tool arguments. Do not place protocol metadata inside `params.arguments`.

## Tools

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_data` | Optional `limit` from 1 to 50 and `cursor` | Paged dataset descriptors |
| `describe_data` | Required dataset `id` | Fields, metrics, provenance and supported query fields |
| `query_data` | Required `dataset` and exact `query`; optional `observations`, `from`, `limit`, `cursor` | Exact dated observation, paged calendar-day history, or explicit local basis check |

The default fund dataset IDs are `fund-observations.sample` and `fund-observations.local`. Version 1.6.4 also lists `reference-rates.sofr` without a network flag; the default query for that dataset requires an `asOf` cutoff. The sample dataset is bundled synthetic data and cannot be overridden. Its descriptor includes a `series` array derived from available fixture rows, deduplicated by fund identity and metric. Each item includes `metric`, `title`, `subject`, `revision`, `unit`, `basis`, `currency` and a `query` containing fund identity and metric. Its example distinguishes unit NAV, an unadjusted close, a missing date, and a disclosed holding weight. For point and history reads, the local dataset requires the caller to pass `observations` explicitly. It accepts at most 256 exact Fundlix observation records. It does not read file paths or execute code. The caller should read and authorize its local file before calling the tool. Because the server cannot independently verify a local source, local rows retain provider and reference fields but their identity evidence is demoted to `request-only`; an explicitly synthetic row remains marked synthetic.

From 1.7.0, `list_data` and `describe_data` include the same [fund metric definitions](API.md#check-whether-two-fund-data-columns-can-be-compared) as the SDK basis check. `metricDefinitions` gives each metric’s meaning, typical misuse and availability: `example-row` means a synthetic row exists somewhere in the fixture, `no-example-row` means the fixture does not contain that metric, and `caller-supplied` means no local data is inferred. The definition version is `fundlix-fund-column-basis@1`. A supported metric is not a supplied value.

In the bundled sample, `series[].exampleQuery` is a complete query you can pass unchanged to `query_data` with the sample dataset ID. Choose the series by both fund identity and metric: the same fund's close is not its unit NAV. The example uses the row's observation date and, when recorded, its disclosure date as the `knownBy` cutoff. A null cutoff makes no claim about what was known on that date. These are synthetic examples, not current quotes. The existing `series[].query` remains an undated template for your own query. Older installed builds without `exampleQuery` require you to provide `on` and `knownBy` yourself.

The query has the shape `{ "fund": { "market": "SSE", "code": "510300", "shareClass": null }, "metric": "unit-nav", "on": "2028-02-29", "knownBy": null }`. Supported metrics are `unit-nav`, `cumulative-nav`, `adjusted-nav`, `close` and `holding-weight`. Only `unit-nav`, `cumulative-nav`, `adjusted-nav` and `close` support a range. A disclosed holding weight is point-only: omit `from`, even for a single day. Version 1.6.4 exposes `historyMetrics` in both `list_data` and `describe_data`; an empty list means no range queries. Version 1.6.3 has no such field: its dataset-wide `supportsHistory: true` does not apply to every metric. History takes an inclusive `from` date and is limited to 366 calendar days. Use the returned opaque `nextCursor` to fetch the next page of the same dataset, normalized query, date range and evidence. You may change the page size. If you change the query or its results, or a cursor from an older server no longer works, `INVALID_CURSOR` means to discard the old partial result and start again from the first page. A history page preserves missing dates and includes the full-series `latestAvailable` summary.

Every fund-observation result retains the selected observation's original date, publication date, retrieval time, basis, unit, currency, value, provider, source reference and identity evidence. Values are decimal strings. A known-by cutoff hides an observation published later or with unknown publication date. The server does not carry values across gaps, mix fund identities or substitute metrics.

For a fund query with an impossible date (for example, February 30), do not retry it as missing market data. Version 1.6.4 keeps `FUND_DATA_INVALID_CONTRACT` as the first text block and `structuredContent.error`; the optional `structuredContent.diagnostic` names `query.on` or `query.knownBy` and gives `invalid-calendar-date` or `before-observation-date`. Check the two requested dates rather than silently moving a cutoff. A valid date with no matching row still returns `status: "missing"` and `observation: null`, not a tool error. Version 1.6.3 does not supply these field hints.

### Compare the basis of two local fund columns

From 1.8.0, the existing `list_data` and `describe_data` descriptor for `fund-observations.local` advertises `basisComparison` (operation `compare-basis`, query fields and result schema). The server still exposes exactly the same three tools and default dataset IDs. Call `query_data` with `dataset: "fund-observations.local"` and `query: { operation: "compare-basis", left, right, knownBy }`, where `left` and `right` are the exact original `FundColumn` objects from the [SDK/API guide](API.md#use-the-same-basis-check-through-the-local-cli-or-mcp). Use the output of `node examples/research.mjs --basis-input` as a synthetic example: remove its `schemaVersion`, add `operation: "compare-basis"`, and put that object in `query`. The original row and applicable profile (for a fund-record or benchmark column) must be supplied inline; no file path, `observations`, `from`, `limit`, `cursor`, public source flag, or numeric tolerance is used. Both CLI and MCP use the same bounded local adapter and original SDK comparison; the inline comparison input is capped at 128 KiB. Invalid input returns a bounded structured tool error. Valid non-comparable/incomplete/unverified results are not tool errors; check their `status` and `reasons`.

This operation never reads a provider and does not certify evidence. Synthetic/request-only source labels and original references stay intact; an observation's caller-asserted `verified-response` label becomes `request-only` in both local adapters. The existing point/history and public reference-rate query modes remain unchanged.

Errors are returned as MCP tool errors with stable messages such as `LOCAL_OBSERVATIONS_REQUIRED`, `UNKNOWN_DATASET`, `INVALID_CURSOR`, or the underlying Fundlix validation code. There is no live provider access by default; the explicitly enabled SOFR and CPI-U options are the only exceptions. Existing CLI commands and library functions keep their separate authorization and network behavior.

Version 1.6.4 honors [MCP cancellation](https://modelcontextprotocol.io/specification/2025-03-26/basic/utilities/cancellation): when a client sends `notifications/cancelled` for an in-flight public SOFR or CPI-U query, the server aborts that read and does not send a late result. This does not undo a request already sent to the provider, stop another query, or revoke access for the session. If the output stream finishes, closes, or fails, the server also signals cancellation to its in-flight reads and stops dispatching further work for that session, suppressing late results. Closing input alone may be a normal half-close and does not cancel requests whose output remains open. These events do not prove upstream processing stopped or affect another client session. Restart without the relevant public flag to disable future network reads. Version 1.6.3 ignores cancellation notifications.

### First public SOFR observation

Start the installed MCP server with `--public-sofr`. The default server stays offline; installing the package or listing datasets does not enable a public read. In your MCP client, call `query_data` with these **arguments** (also valid on the published 1.6.3):

```json
{"dataset":"reference-rates.sofr","query":{"metric":"rates.sofr","on":"2025-01-02"}}
```

This date has a published observation in the [Federal Reserve’s SOFR table](https://fred.stlouisfed.org/data/SOFR), sourced from the New York Fed. On success, check `status: "available"`, `observation.observedOn: "2025-01-02"`, unit `percent`, and the source. This is an effective-day lookup, not a claim about what was known that day. A timeout or unavailable provider is not a missing observation or permission to fill in a rate. A successful read with no record for the requested day returns `missing`. Neither case supplies a numeric observation.

In 1.6.4, `list_data` and `describe_data` expose the same query as `series[0].exampleQuery`; pass it unchanged as `query` with the dataset ID. The existing `series[0].query` remains an undated template. On npm 1.6.3 use the explicit arguments above. Discovery never sends a provider request.

### Public CPI-U

Use `fundlix-data-mcp --public-cpi-u` (or `fundlix-data --mcp-server --public-cpi-u`) to opt into the official BLS exact-month reader. It does not enable SOFR or any other provider. Call `query_data` with `{"dataset":"reference-statistics.cpi-u","query":{"metric":"statistics.cpi-u","month":"2025-01"}}`. A fund code and a day are neither required nor accepted. Version 1.6.4 also exposes the same complete query in `series[0].exampleQuery` on discovery; on npm 1.6.3 use the explicit arguments above. The observation is a monthly, unadjusted CPI-U index level (1982–84 = 100), not an inflation rate, publication timestamp or historical vintage. Version 1.6.3 searches a rolling three-year window; older observations can appear missing even when BLS published them. Version 1.6.4 asks BLS for the specified year once. A missing month is never zero. No API key is required.

USD/CAD remains available through the [standalone CLI and SDK](README.md); it is not an MCP dataset.

### Historical SOFR

Call `query_data` with dataset `reference-rates.sofr`. In 1.6.4 no public flag
is needed for offline replay: supply `asOf` and optional `history` alongside
`metric: "rates.sofr"` and `on` in the query. On version 1.6.3 the
same historical operation requires `--public-sofr` for dataset discovery. Use the [caller-supplied ledger](API.md#sofr-as-known-at-a-cutoff--截止时点可知的-sofr).
A historical request never calls the network. It returns `fundlix-sofr-vintage@1`
with either the selected observation and its version or a null observation and a
missing reason. A ledger without a cutoff is invalid. Without either field the
original public effective-day query is unchanged.
