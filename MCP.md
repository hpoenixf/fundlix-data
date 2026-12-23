# Fundlix Data MCP server

`@fundlix/data` includes an optional stdio MCP server in the same package. It uses newline-delimited JSON-RPC over stdin and stdout, has no MCP SDK runtime dependency, and makes no network requests by default. The library remains usable without starting the server.

CPI-U and bound history cursors are available from 1.6.0; runnable dated examples in the bundled catalog require 1.6.2 or later. Install `npm install --save-exact --ignore-scripts @fundlix/data@1.6.3` in your client project. To test the release before it is on npm, run `npm ci --ignore-scripts` and `npm run build` in this checkout, then point the client at `node` and the absolute path to `dist/mcp-cli.mjs`. Alternatively, run `npm pack` and install the resulting tarball locally.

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

The existing `fundlix-data` CLI can also start this server with `fundlix-data --mcp-server`. No key or environment variable is required. The server advertises only read-only tools. For negotiated MCP 2025-03-26, all three descriptors explicitly set `readOnlyHint: true`. Catalog and descriptor reads have `openWorldHint: false`; `query_data` is also closed by default but advertises `openWorldHint: true` when a public data source is explicitly enabled. These are descriptive [MCP tool annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/), not authorization or a client approval override. Older 2024-11-05 clients keep the original descriptor shape.

In a `tools/call` request, clients may attach an optional MCP `params._meta` object, such as a progress token. The server ignores it; it does not stream progress or widen the validated tool arguments. Do not place protocol metadata inside `params.arguments`.

## Tools

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_data` | Optional `limit` from 1 to 50 and `cursor` | Paged dataset descriptors |
| `describe_data` | Required dataset `id` | Fields, metrics, provenance and supported query fields |
| `query_data` | Required `dataset` and exact `query`; optional `observations`, `from`, `limit`, `cursor` | Exact dated observation or paged calendar-day history |

The default dataset IDs are `fund-observations.sample` and `fund-observations.local`. The sample dataset is bundled synthetic data and cannot be overridden. Its descriptor includes a `series` array derived from available fixture rows, deduplicated by fund identity and metric. Each item includes `metric`, `title`, `subject`, `revision`, `unit`, `basis`, `currency` and a `query` containing fund identity and metric. Its example distinguishes unit NAV, an unadjusted close, a missing date, and a disclosed holding weight. The local dataset requires the caller to pass `observations` explicitly. It accepts at most 256 exact Fundlix observation records. It does not read file paths or execute code. The caller should read and authorize its local file before calling the tool. Because the server cannot independently verify a local source, local rows retain provider and reference fields but their identity evidence is demoted to `request-only`; an explicitly synthetic row remains marked synthetic.

In the bundled sample, `series[].exampleQuery` is a complete query you can pass unchanged to `query_data` with the sample dataset ID. Choose the series by both fund identity and metric: the same fund's close is not its unit NAV. The example uses the row's observation date and, when recorded, its disclosure date as the `knownBy` cutoff. A null cutoff makes no claim about what was known on that date. These are synthetic examples, not current quotes. The existing `series[].query` remains an undated template for your own query. Older installed builds without `exampleQuery` require you to provide `on` and `knownBy` yourself.

The query has the shape `{ "fund": { "market": "SSE", "code": "510300", "shareClass": null }, "metric": "unit-nav", "on": "2028-02-29", "knownBy": null }`. Supported metrics are `unit-nav`, `cumulative-nav`, `adjusted-nav`, `close` and `holding-weight`. Only `unit-nav`, `cumulative-nav`, `adjusted-nav` and `close` support a range. A disclosed holding weight is point-only: omit `from`, even for a single day. Builds with metric-level discovery expose `historyMetrics` in both `list_data` and `describe_data`; an empty list means no range queries. The pinned npm 1.6.3 has no such field: its dataset-wide `supportsHistory: true` does not apply to every metric. History takes an inclusive `from` date and is limited to 366 calendar days. Use the returned opaque `nextCursor` to fetch the next page of the same dataset, normalized query, date range and evidence. You may change the page size. If you change the query or its results, or a cursor from an older server no longer works, `INVALID_CURSOR` means to discard the old partial result and start again from the first page. A history page preserves missing dates and includes the full-series `latestAvailable` summary.

Every fund-observation result retains the selected observation's original date, publication date, retrieval time, basis, unit, currency, value, provider, source reference and identity evidence. Values are decimal strings. A known-by cutoff hides an observation published later or with unknown publication date. The server does not carry values across gaps, mix fund identities or substitute metrics.

For a fund query with an impossible date (for example, February 30), do not retry it as missing market data. Builds with date diagnostics keep `FUND_DATA_INVALID_CONTRACT` as the first text block and `structuredContent.error`; the optional `structuredContent.diagnostic` names `query.on` or `query.knownBy` and gives `invalid-calendar-date` or `before-observation-date`. Check the two requested dates rather than silently moving a cutoff. A valid date with no matching row still returns `status: "missing"` and `observation: null`, not a tool error. The pinned npm 1.6.3 does not supply these field hints.

Errors are returned as MCP tool errors with stable messages such as `LOCAL_OBSERVATIONS_REQUIRED`, `UNKNOWN_DATASET`, `INVALID_CURSOR`, or the underlying Fundlix validation code. There is no live provider access by default; only explicitly enabled public readers can use the network. Existing CLI commands and library functions keep their separate authorization and network behavior.

Builds with [MCP cancellation](https://modelcontextprotocol.io/specification/2025-03-26/basic/utilities/cancellation) honor a client's `notifications/cancelled` for an in-flight public data query. The server aborts that read and does not send a late result. This does not undo a request already sent to the provider, stop another query, or revoke access for the session. Restart without the relevant public flag to disable future reads. The pinned npm 1.6.3 ignores cancellation notifications.

### First public SOFR observation

Start the installed MCP server with `--public-sofr`. The default server stays offline; installing the package or listing datasets does not enable a public read. In your MCP client, call `query_data` with these **arguments** (also valid on the published 1.6.3):

```json
{"dataset":"reference-rates.sofr","query":{"metric":"rates.sofr","on":"2025-01-02"}}
```

This date has a published observation in the [Federal Reserve’s SOFR table](https://fred.stlouisfed.org/data/SOFR), sourced from the New York Fed. On success, check `status: "available"`, `observation.observedOn: "2025-01-02"`, unit `percent`, and the source. This is an effective-day lookup, not a claim about what was known that day. A timeout or unavailable provider is not a missing observation or permission to fill in a rate. A successful read with no record for the requested day returns `missing`. Neither case supplies a numeric observation.

In builds with the dated public example, `list_data` and `describe_data` expose the same query as `series[0].exampleQuery`; pass it unchanged as `query` with the dataset ID. The existing `series[0].query` remains an undated template. On npm 1.6.3 use the explicit arguments above. Discovery never sends a provider request.

### Public CPI-U

Use `fundlix-data-mcp --public-cpi-u` (or `fundlix-data --mcp-server --public-cpi-u`) to opt into the official BLS exact-month reader. It does not enable SOFR or any other provider. Call `query_data` with `{"dataset":"reference-statistics.cpi-u","query":{"metric":"statistics.cpi-u","month":"2025-01"}}`. A fund code and a day are neither required nor accepted. Builds with the CPI-U example also expose the same complete query in `series[0].exampleQuery` on discovery; on npm 1.6.3 use the explicit arguments above. The observation is a monthly, unadjusted CPI-U index level (1982–84 = 100), not an inflation rate, publication timestamp or historical vintage. The published npm 1.6.3 pinned above searches a rolling three-year window; older observations can appear missing even when BLS published them. Builds containing the exact-year query ask BLS for the specified year once. A missing month is never zero. No API key is required.

### Public USD/CAD reference rate

In builds with `--public-boc-fx`, start `fundlix-data-mcp --public-boc-fx` (or `fundlix-data --mcp-server --public-boc-fx`). This enables only the Bank of Canada’s `FXUSDCAD` series. The pinned npm 1.6.3 supports the CLI command `fundlix-data boc-usd-cad --on 2025-10-01`, not this MCP flag.

Call `query_data` with `{"dataset":"reference-fx.usd-cad","query":{"metric":"fx.usd-cad","on":"2025-10-01"}}` or use the dated `exampleQuery` from discovery. This is the indicative daily average of **CAD per 1 USD**, not USD per CAD, a live quote or a trading price. On success, read the decimal string, the exact observation day and the source. A successful exact-date read of an empty series gives `not-reported`; an HTTP 429 gives `rate-limited`; connection or response failures give `unavailable`. All three return a null observation, never a previous day’s rate.

[Bank of Canada Valet](https://www.bankofcanada.ca/valet-api-how-to/) provides the original data free of charge. Attribute the Bank, identify any changes and follow the [terms](https://www.bankofcanada.ca/terms/), including notifying prospective users of paid services in advance that the data is available free from the Bank.

### Historical SOFR

Enable `--public-sofr` and call `query_data` with dataset `reference-rates.sofr`.
Add `asOf` and optional `history` inside `query` alongside `metric: "rates.sofr"`
and `on`. Use the [caller-supplied ledger](API.md#sofr-as-known-at-a-cutoff--截止时点可知的-sofr).
A historical request never calls the network. It returns `fundlix-sofr-vintage@1`
with either the selected observation and its version or a null observation and a
missing reason. A ledger without a cutoff is invalid. Without either field the
original public effective-day query is unchanged.
