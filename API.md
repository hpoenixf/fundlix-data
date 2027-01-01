# @fundlix/data 1.x

Use the package root from ESM. The package has no runtime dependencies. The public types ship with the JavaScript. The 1.x compatibility promise covers the root exports, the documented CLI flags, the existing error codes and the meaning of the versioned results below. Consumers should ignore additional output fields. A change in these meanings or removal of an entry point requires a new major version. Provider availability and entitlements remain external to the package.

## Start with one question

Save the result of `npx fundlix-data --example` as `sample.json`, then run this example as a module.

```js
import { readFileSync } from 'node:fs'
import { readFund, selectFundHistory, FundDataError } from '@fundlix/data'

const { query, observations } = JSON.parse(readFileSync('sample.json', 'utf8'))
try {
  const day = await readFund(query, observations)
  const history = selectFundHistory(query, observations, '2028-02-28')
  console.log(day.status, day.observation?.value, history.days.map(d => d.status))
} catch (error) {
  if (!(error instanceof FundDataError)) throw error
  console.error(error.code)
  process.exitCode = 1
}
```

The sample returns `available`, `1.2345` and two statuses, `missing` then `available`. Changing the query metric to `close` selects 1.3200. All figures in the example are synthetic.

## Source and query contract

- Validate external JSON with `fundIdentity`, `fundQuery` and `fundObservation`. They return normalized copies. Exact fields are shown in the [editable fixture](examples/fund-observations.v1.json). Additional input fields are rejected. Decimal values are strings with up to 12 integer and 12 fractional digits. Use null for unavailable values. A numeric zero is represented by the string `"0"`.
- A `FundQuery` includes market, code, share class, metric, observation date `on` and optional cutoff expressed as `knownBy` or null. CN-OTC requires a share class. A feeder and its target ETF have separate codes. Keep unit, cumulative and adjusted NAV separate from each other and from an unadjusted close.
- A `FundSource` is an array of at most 256 rows or a trusted application function `(query, signal) => rows` that may be async. Only the normalized frozen query and optional cancellation signal reach the function. Keep secrets in its closure and use public references in rows. The observation source reference accepts up to 1024 characters, preserving long public fund-manager PDF locators without truncation; surrounding whitespace and control characters are still invalid. The application controls network access, deadlines, credential isolation and source authorization. Pass the signal through to stop underlying I/O. A local CLI fixture or replacement/compare file/stdin is caller-supplied JSON, not provider authentication: point, history and numeric comparison demote an asserted `verified-response` to `request-only` (as do local MCP queries and basis comparison). Original references, values and explicit synthetic labels remain; a numeric comparison of available request-only records is unverified rather than a verified match. Already authenticated data supplied directly to the SDK and authorized live readers retain their existing behavior.
- `readFund(query, source, {signal})` reads one selected source. There is no automatic retry or fallback. `selectFundObservation(query, rows)` performs the synchronous selection. Both yield a `FundObservationResult` with schema `fundlix-fund-observation-result@1`. An exact row with an available value may be used. Other statuses are `missing`, `forbidden`, `stale` and `not-yet-disclosed`. The observation is null if no row matches. Non-available observations carry a null value.
- With a cutoff, the day of disclosure must be known and no later than the cutoff. Retrieval time alone does not establish disclosure. Use UTC ISO timestamps with milliseconds for retrieval and YYYY-MM-DD calendar dates for observations and disclosures.
- `selectFundHistory(query, rows, from)` yields a `FundHistory` with schema `fundlix-fund-history@1`. It returns one result per calendar day from `from` through `query.on` inclusive, up to 366 days. `latestAvailable` is the most recent usable row in the range or null. A missing final day remains missing. A series must use one provider, currency and identity evidence level. A local source file can be used with `--input sample.json --source rows.json --from 2028-02-28`.
- `compareFundObservations(query, leftRows, rightRows, tolerance)` yields a `FundComparison` with schema `fundlix-fund-comparison@1`. The tolerance is an absolute decimal string in the same units, default `"0"`. Results are `match`, `conflict`, `incomplete`, `incomparable` or `unverified`. The two identity records, currency and disclosure cutoffs determine comparability. A match between two channels does not prove independent origin. For cumulative or adjusted NAV the observation schema does not identify the provider’s adjustment or income method. The result includes `measurementBasis: "unverified"` and `measurementBasisReason: "adjustment-or-income-method-unspecified"`, even if the numeric status is `match` or `conflict`. Treat the difference as numeric only, not a comparable return or independent evidence. Existing numeric status, precision and CLI exit codes are unchanged. An absent warning does not certify source independence or the provider methodology. Use `compareFundColumnBasis` when evaluating measurement compatibility. Holdings without a constituent identifier cannot be compared or treated as a time series. An available ETF close must be strictly positive; zero, negative or forward-adjusted inputs are not valid unadjusted closes. Represent a missing or suspended observation with a null price, not zero.

## Check whether two fund data columns can be compared

Introduced in 1.7.0, `compareFundColumnBasis(left, right, knownBy)` is a local SDK explanation, not a new data source or a return calculation. Use the original dated records already returned by the readers, or import authorized records with the existing types:

| Input | Column |
| --- | --- |
| `{kind: 'observation', row}` | Existing `FundObservation`: unit, cumulative, adjusted NAV, or unadjusted closing price |
| `{kind: 'fund-record', profile, row}` | Existing selected `FundRecord` with the applicable `FundProfile`: unit NAV, raw price, disclosed adjusted series or cash distribution |
| `{kind: 'benchmark', profile, row}` | Existing selected `BenchmarkLevel` with the applicable profile |

The result's `schemaVersion` is `fundlix-fund-column-basis@1`. Each column identifies its exact fund/share or benchmark, metric, original unit and currency, measurement basis, income flag, observation/disclosure/effective dates, source, revision, meaning and limitations. Fields absent from the original contract remain null. Supply a valid shared disclosure-day cutoff on or after the observation dates; for a versioned record supply the eligible profile. The original validators still enforce the record and profile contracts. A later disclosure or effective date retains its supplied locator and revision, but its value is null in the comparison; retrieval time does not prove it was known then. The helper examines the supplied version, not the latest correction. Use `readFundSeries` to select a version before comparing.

- `comparable` means the documented basis, identity, dates, scale and currency agree and both values are usable. It does not establish independent evidence or equal numbers. Use `compareFundObservations` for its separate, existing two-source numeric check.
- `incomparable` lists specific incompatible fields, e.g. A/C shares, price versus NAV, benchmark points versus currency per share, or different adjustment/income methods. Even two input contracts with similar reported values are not automatically identified as equivalent.
- `incomplete` preserves a specific unavailable/after-cutoff reason. Use the normal readers to find missing rows; this helper takes actual supplied records, not invented placeholders.
- `unverified` includes generic cumulative or adjusted NAV whose methodology is not specified by the observation contract, absent adjustment/income metadata, or request-only identity evidence. The holding-weight, split and adjustment-factor measures are outside this direct column check.

Published 1.7.0 added the same definitions for fund-observation metrics to the existing MCP `list_data` and `describe_data` responses as `metricDefinitions`, with `metricDefinitionVersion`. A bundled metric marked `example-row` has a row somewhere in the synthetic fixture, not necessarily for the requested share or day. A metric marked `no-example-row` is supported by the observation contract but absent from the fixture. Local dataset definitions say `caller-supplied`; no row is inferred. In 1.7.0 this was discovery metadata only; see the explicit local operation below for the executable basis check.

When comparing a cash distribution with a same-share series, `cashTreatment: 'do-not-add-income-already-included'` warns against counting income twice; it is not proof that a particular dividend was already incorporated. An unknown flag remains `income-treatment-unknown`, not false. No return, fee, FX, gap fill, independent-source certification or trading calculation is performed here.

Run `node examples/research.mjs --columns` from the built checkout (or run the installed package's `examples/research.mjs --columns`). Its synthetic records show a same-basis pair, A/C mismatch, NAV versus price, missing cumulative/adjusted NAV, unknown adjustment, late correction, cash versus an explicitly income-included series, and a benchmark. **中文：** 同份额同口径才可直接比较；累计净值不等于分红再投资收益，场内价格不等于净值。缺少复权方法、含息方式或截止日前披露的，不猜。若序列已含收入，不能再把现金分红直接加一次。原始值、日期、来源和修订均保留，不计算收益。

### Use the same basis check through the local CLI or MCP

The SDK still exposes `compareFundColumnBasis(left, right, knownBy)`. From 1.8.0, for the local CLI mode, supply a JSON object `{ "schemaVersion": "fundlix-fund-column-basis-input@1", "left": FundColumn, "right": FundColumn, "knownBy": "YYYY-MM-DD" }`, using the exact two original column objects described above. The existing input-file/stdin size limit of 128 KiB applies; no source paths are fetched from the column objects, no tolerance or history option applies, and no calculation or network read occurs.

```sh
# In a built source checkout:
node examples/research.mjs --basis-input > basis.json
node dist/cli.mjs --input basis.json --basis

# In a project with the local npm package installed:
node node_modules/@fundlix/data/examples/research.mjs --basis-input > basis.json
./node_modules/.bin/fundlix-data --input basis.json --basis
# Or: ./node_modules/.bin/fundlix-data --input - --basis < basis.json
```

`--basis` prints the same basis result as the SDK (`comparable`, `incomparable`, `incomplete` or `unverified`, with reasons and original sources). Only `comparable` exits 0; other valid statuses print their result and exit 1. Malformed input exits 1 with a bounded error code on stderr, not a partial result. The default local read, history and `--compare` numeric tolerance/exit semantics are unchanged. The basis check does not mean values match or independently verify either source.

The same two original columns and cutoff can be supplied to the existing MCP `query_data` local dataset using `operation: "compare-basis"` ([MCP guide](MCP.md#compare-the-basis-of-two-local-fund-columns)). Both local adapters preserve synthetic and request-only observation classifications. A caller-provided `verified-response` observation is demoted to `request-only` in both adapters, just as in existing MCP local observation queries: whatever the SDK might do with already authenticated rows inside a trusted application, a JSON file or tool argument is not authentication. Original provider/reference fields remain intact. For admitted synthetic or request-only source classifications the outputs match a direct SDK call; if a verified-response label was supplied, compare the SDK result using the same downgraded label. Fund-record/benchmark measurement descriptions likewise do not certify the source. Use only authorized source references, not credentials or private input.

## Check two exact fund interval endpoints

`compareFundIntervalBasis({ profile, metric, from, through, knownBy }, rows)` selects two explicitly requested dates with the same cutoff using `readFundSeries`. Supply the already selected `FundProfile` for one fund/share class and rows of one explicit metric (`unit-nav`, `raw-price`, or `provider-adjusted`). `from` must precede `through`; the existing 366-day inclusive limit and cutoff/profile validation apply. Cash, ratios, different fund identities or mixed metrics are invalid input, not substitutes for either endpoint. No prior/next-day fill or provider request is performed.

The `fundlix-fund-interval-basis@1` result gives each endpoint's requested `on`, selection `status` and `column` (the same original measurement description as the same-day comparison, or null). If both values are eligible, `comparable` checks currency, scale, adjustment and income basis across the two dates, not equal dates or numbers. `incomparable` reports mismatched measurement fields; `unverified` means necessary method/income details are unknown. A missing, ambiguous, null-valued, or only later-disclosed endpoint is `incomplete`; when the cutoff excludes every version the endpoint is simply missing, with no later value or locator exposed. Available and published-null columns preserve their source, revision, observation and disclosure dates. Later corrections within the cutoff remain governed by the original versioned reader. The result does **not** establish uninterrupted coverage, comparable methodology beyond the disclosed fields, independent sources, or compute returns, fees, currency conversions, split/dividend adjustments or portfolio performance. Those decisions remain with the caller.

Run `node examples/research.mjs --interval` from the built checkout or the installed package's example directory. The synthetic first and last unit NAVs retain the original eligible revisions, while an exact missing final date remains incomplete. **中文：** 只核起止两端同份额、同指标的原始净值或价格及口径，不顺延缺日，不采用截止日后的修订，不把口径可比当作收益已算出。

## Read an explicitly supplied fund fee announcement

`selectFundFeeNotice({ fund, currency, feeType, on, knownBy }, rows)` reads structured, caller-authorized annual fee declarations. The first slice covers management, custody and sales-service annual rates only; no transaction tiers, additional providers, scraping or investor savings. It uses the existing exact fund/share identity and date-only publication/revision contract. For each `FundFeeNotice`, supply the existing `source`, `revision`, `disclosedOn`, `retrievedAt`, plus a **stable `noticeId` for one independently versioned fee declaration** (not an entire document containing multiple share classes or clauses), exact candidate `fund` and `currency` (the share denomination, not a currency of the annual rate), `feeType`, `applicability` (`confirmed` or `unknown`), inclusive `effectiveFrom`/`effectiveThrough` (null end means explicitly open-ended), original `rate` and `previousRate` (each null or `{ unit: "percent-per-year" | "basis-points-per-year", value: decimalString }`), `disclosedChange` (`reduced`, `increased`, `unchanged`, or `unknown`) and source page/clause `locator`. Use a distinct notice ID for each independently versioned clause. A correction of the same declaration must retain its notice ID even if it changes the affected share, denomination, fee type or window. The dated record need not have been retrieved at the historical cutoff, but cannot claim retrieval before its publication.

A stated change requires two original rates. Contradictory same-unit declarations are invalid; the source's declaration is preserved, not inferred or converted between units. A candidate with unknown applicability is not evidence that the selected share is covered. Use `unknown` when supplying such a candidate for the queried identity; do not map a known C-share announcement to A. A prior rate field describes the announcement, **not** a historical validity window: to verify the fee before a change, supply an applicable earlier declaration with its own window. An absent new announcement or missing rate never establishes that fees were unchanged.

The `fundlix-fund-fee-notice@1` result selects the latest disclosed revision of each notice ID within `knownBy` before checking the selected share, denomination, fee type and effective date. `available` gives the original declaration; `missing` means no applicable known declaration; `unresolved` means unknown applicability or rate; `ambiguous` means co-latest conflicting revisions or overlapping active declarations. Other statuses have no selected row. A later correction that moves a clause to another share or changes its window cannot revive the older version. `history` retains cutoff-eligible versions of declarations that relate to the requested share/denomination/type (including the corrected scope of the same declaration); these are source evidence, not necessarily applicable fees. Never use a history row as the selected fee. Supply non-overlapping explicitly documented windows for different declarations; overlapping claims are not resolved by choosing the newer notice ID. Exact units, decimal strings, prior and current rates, locator and publication/effective dates survive readback. No percentage difference, conversion, actual charge or fee savings is computed.

Run `node examples/research.mjs --fees` in a built checkout or the installed example directory: the fictional C-share reduction is unavailable before its effective date, 0.4000 is selected at the original cutoff, 0.4500 at the later correction cutoff, and A has no matching declaration. **中文：** 公告何时披露、哪类份额、何种费率、哪天起生效是四件事；没有证据不等于没降费，数据包只保留原费率和原条款，不推算个人节省金额。

## Read a supplied fund holdings disclosure without inventing coverage

`selectFundHoldingsReport({ fund, currency, reportPeriodEnd, knownBy, assetScope }, rows)` reads explicitly supplied, authorized structured holdings tables without contacting a vendor. Queries identify one exact fund share and denomination, one report period and one table asset scope (`stock`, `bond`, `fund` or `all-securities` for a table containing these supported security classes). No name lookup, feeder-to-target substitution, prior-period fallback or assumption that A/C shares use the same report. Supply a bounded array of at most 64 report versions with at most 4,096 position rows total.

Each `FundHoldingsReport` uses existing `source` (up to 1,024 characters for original manager report URLs), `revision`, `disclosedOn`, `retrievedAt`, plus a stable `reportId` for **one independently versioned table** (not the whole document, so a stock table and a bond table have distinct IDs), exact candidate `fund` and share `currency`, `scopeEvidence` (`confirmed` or `unknown` as supplied by the caller), `reportPeriodEnd`, `assetScope`, `coverage` (`top-holdings`, `reported-subset`, `complete`, `unknown`), `denominator` (original disclosed label or null), `unit` (`percent`, `fraction`, or null), table `locator` and `holdings`. Each position explicitly supplies `asset`, `market`, `security` (the original identifier ending in the exact `.` + market suffix, e.g. `EXAMPLE.NYSE`), original `name` or null, original nonnegative decimal-string `weight` or null, and page/row `locator`. This contract records disclosed long-position weights only, not short/derivative exposures or other asset totals. Unknown unit or denominator remains null; a numerical string with unknown unit is retained as reported, not interpreted as percent or fraction. Duplicate security identities within one table, incompatible asset scope and out-of-range known-unit weights are invalid. No alias mapping or percentage/fraction conversion.

The `fundlix-fund-holdings-report@1` result selects the latest **whole table revision** within `knownBy` using the existing versioned disclosure reader, before checking its exact scope; a correction retains its `reportId` even if it changes the fund, denomination, period or asset scope. `available` means an applicable supplied table was selected, not that the caller's data was independently authenticated or all positions/weights are known. `missing` means no applicable known table; `unresolved` means the candidate's exact share scope was not confirmed; `ambiguous` means co-latest conflicting/duplicate revisions or multiple applicable reports. Other statuses return no selected row. No merge of tables, earlier-position backfill or latest-on-a-different-period fallback. `history` retains cutoff-eligible versions of related tables, including a corrected scope of the same ID; it is evidence, not a set of current positions. Later disclosures are never included at an earlier cutoff.

The coverage and denominator labels belong to the reported table, not an inferred portfolio: even declared `complete` is limited to the stated table scope, and is not certification of total fund coverage or of known weights. Do not infer a 100% sum, zero for a missing security, or zero holdings from an empty supplied table. Type, denominator, weight strings, missing weights, actual zeros and source/page locators survive readback. No portfolio overlap, inferred fund exposure or private account calculation is performed. This local contract neither replaces the existing HiThink holdings reader nor supplies an index's membership.

Run `node examples/research.mjs --holdings-report` in a built checkout or installed example directory for a synthetic subset (unknown denominator, an explicit null weight, a later correction and another share that remains missing). **中文：** 持仓报告的披露日、报告期、份额、表格范围、权重单位及分母一同保留；只公布部分持仓时，不把未出现的证券视为零，不拼表、不自动补权重。

## Error handling

Use `error instanceof FundDataError` and its typed `code`. The message keeps the same code for existing 0.2 consumers. The CLI writes a code to stderr on invalid input and exits 1. A valid local read, including one with missing days, exits 0. Comparison mode exits 0 only for a match.

| Code | Next step |
| --- | --- |
| `FUND_DATA_INVALID_CONTRACT` | Check shape, dates, decimal strings, units, metric basis and the row limit. |
| `FUND_DATA_AMBIGUOUS_OBSERVATION` | Resolve duplicate values for the same identity, day and metric at the source. |
| `FUND_DATA_SOURCE_FAILED` | Check the callback locally. Its raw exception is withheld. |
| `FUND_DATA_CANCELLED` | The caller cancelled the read. |
| `FUND_DATA_INVALID_TOLERANCE` | Supply a nonnegative decimal string. |
| `FUND_DATA_INVALID_RANGE` | Check both dates and the inclusive 366-day limit. |
| `FUND_DATA_INCONSISTENT_SERIES` | Split different providers, currencies or evidence levels. |
| `FUND_DATA_UNSUPPORTED_HISTORY`, `FUND_DATA_UNSUPPORTED_COMPARISON` | Use the holdings reader for constituent-level evidence. |
| `FUND_DATA_INVALID_DATE`, `FUND_DATA_INVALID_NAV_REQUEST`, `FUND_DATA_INVALID_HOLDINGS_REQUEST` | Check the adapter's identifiers and date format before retrying. |

The existing SEC reader keeps `SecEdgarError`. Provider-specific failures such as a quota, missing entitlement or unavailable service remain distinct result statuses where applicable. See the [provider policy](https://github.com/hpoenixf/fundlix-data/blob/main/PROVIDERS.md).

## US reference data and unadjusted closes (1.1)

The following functions return promises. Pass dates as YYYY-MM-DD and CPI months as YYYY-MM. An available value is a decimal string. The result separates the requested date, observation date and UTC retrieval time. Missing or rejected values are null. No reader substitutes the nearest session, a projected rate, or a different provider.

| Root export | Meaning and limits |
| --- | --- |
| `readFredDgs10(on, {apiKey, vintage?})` | [DGS10](https://fred.stlouisfed.org/series/DGS10), daily US ten-year constant maturity yield in percent, sourced from the Board of Governors via FRED. Pin an optional real-time date on or after the observation day to check the version available then. An omitted vintage requests today's version and may include revisions. A dot or empty series is missing. A vintage is not a release timestamp. |
| `readSofr(on)` | [New York Fed SOFR](https://www.newyorkfed.org/markets/reference-rates/sofr), overnight rate in percent by effective date. Publication may occur later. |
| `readCpiU(month)` | [BLS CUUR0000SA0](https://data.bls.gov/timeseries/CUUR0000SA0), all urban consumers, US city average, all items, unadjusted index (1982–84 = 100). Unlike 1.6.3, which only searches a rolling three-year window, 1.6.4 uses BLS's [year-specific read-only POST](https://www.bls.gov/developers/api_signature.htm) for exactly one series and one year. Returns requestedMonth and observedMonth. An unreported month is missing; a conflicting response year is invalid. The published index is not an as-of vintage. No annual average or percentage change is substituted. |
| `readUsClose(provider, symbol, on, {apiKey})` | Choose `alphavantage` or `twelvedata`. Symbols are IBM, SPY, IVV, VOO and QQQ. These US listings are denominated in USD. Alpha Vantage compact daily returns up to the most recent 100 sessions, so a missing date may be outside the window. Twelve Data uses adjust=none and the next midnight as exclusive end. It must confirm USD, venue, interval, symbol, time zone and date. Alpha Vantage confirms the symbol and time zone. Its currency and venue rely on the supported listing. |
| `compareUsCloses(symbol, on, {alphaVantageKey, twelveDataKey, tolerance?})` | Requires both credentials before making either request. Two concurrent reads. The absolute USD difference is computed in decimal, with up to 12 fractional places. The default tolerance is "0". Outputs match, conflict or incomplete, and exits 0 in the CLI only for match. Retains both results when dispatched. A quote agreement does not establish independent upstream feeds. |

For the US close readers, a daily bar's date is not proof of a final close. In 1.6.4 the US close readers reject today's and future New York dates before checking keys or contacting either provider. Single-source reads return `missing` with reason `historical-only`, no value and no retrieval time. The comparison returns `incomplete` with the same reason and no source reads. This includes after-hours on the same date; midnight only makes the date eligible to query, not proof that a bar exists. Version 1.6.3 applies this check to Alpaca only: choose a prior New York date yourself for Alpha Vantage and Twelve Data on that version.

All readers accept optional `signal` and a trusted `fetchImpl` in their options. Each source read makes at most one request to a fixed origin (GET, or the BLS read-only POST), rejects redirects, disables cache, limits decoded bytes to 128 KiB and sets a 20-second abort signal. The shared reference reader stops waiting locally on cancellation or that deadline even if a trusted adapter ignores the signal; it discards a late response and attempts to cancel a stalled body. This does not establish that the provider stopped processing or that no upstream quota was consumed. The adapter should still pass the signal through to its I/O. Keep request URLs and authorization headers out of logs, instrumentation, model context and returned source links. FRED and Alpha Vantage use secret query parameters on the provider request. Twelve Data uses an authorization header.

Missing credentials return forbidden without sending a request. Other failures include missing, invalid-response, rate-limited, unavailable, timeout and cancelled. A provider may report access or quota failures as general HTTP errors. A missing value does not certify a market holiday. These historical series have no freshness guarantee. Check the requested period, vintage and source before use. No shared cache, automatic fallback, retries, model transmission or trading actions.

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

## Readers added in 1.3.0

- `readAlpacaClose('IVV', '2025-06-12', { keyId, secret })` reads one raw IEX daily bar. The same symbol allowlist as `readUsClose` applies. The timestamp is the bar start at New York midnight, not the closing auction time. An absent bar stays missing. A request for today or later in New York returns missing with reason `historical-only` before checking credentials. Adding a key would not make the date eligible. The feed does not represent consolidated trading, so it is excluded from `compareUsCloses`. A `forbidden` result distinguishes `reason: credentials-required` (a missing or unusable local key pair; no request sent) from `reason: provider-forbidden` (HTTP 401/403; no claim about which entitlement failed). Neither case returns a price.
- `readHiThinkAdjustedCloses({ thscode, from, through, apiKey })` accepts one verified SH or SZ ETF identifier and up to 31 inclusive calendar days in Shanghai. It returns only reported days. On the Shanghai day of the request, even a numeric daily bar is withheld as `{value: null, reason: 'same-day-finality-unconfirmed'}`, including after normal trading hours. The [vendor contract](https://github.com/Hithink-Tech-Org/Financial-API/blob/ebf0d047fad63f84593b3bd08f8ccdf759f1b63d/docs/api/fund/fund-market.md#market-historical) gives a trading date and a series-level effective time, not per-row finalization or publication times. `requestedAt` freezes the cutoff before the network read; `retrievedAt` records its completion. An older reported value is what was returned now, not proof of what was known on that day. Explicitly missing prices stay null; gaps do not imply holidays or suspensions. Currency is unknown. The separate result has basis `close-forward-adjusted` and cannot be passed as an unadjusted observation. No Wind request is made.
- Append `--check-snapshot` to `hithink-month --live VERIFIED_THSCODE A CNY` to request one extra snapshot when a dated value exists. The [provider contract](https://github.com/Hithink-Tech-Org/Financial-API/blob/cb34999d4013b2750892cf9cd44ee9a374346e97/docs/api/fund/fund-performance.md#performance-nav-snapshot) makes the snapshot's `nav_date` optional and independent of `chg_pct_date`. Version 1.6.4 requires the same fund and the same NAV day at Shanghai midnight before reporting `consistent` or `different`; an absent, invalid or other date is `unverified`. This checks two endpoints of one provider, not independent sources. The monthly series remains unchanged. On npm 1.6.3 the comparison ignores dates.

## Local research from versioned disclosures

Build with `npm ci --ignore-scripts && npm run build` and run `node examples/research.mjs`. The [example](examples/research.mjs) imports the public SDK. The [inputs](examples/research-inputs.mjs) are synthetic. Both files ship under `examples/`. These functions accept normalized records from authorized sources and perform no network or file access. Date-only disclosures cannot claim a retrieval earlier than the earliest possible civil start of the disclosure date (UTC+14); this check does not infer a precise source time zone or announcement time. No personal holdings, assumptions or account credentials are required.

Each snapshot carries a source reference, revision, disclosure day and UTC retrieval time. Fields in one snapshot share provenance. Use a separate version for each correction. Day cutoffs include the full source day. Retrieval does not substitute for publication. For market-calendar and NAV disclosure timestamps, supply explicit UTC (`Z` or `+00:00`) or a known offset from `-14:00` to `+14:00` on the same disclosure date. The same offset constraints apply to `knownAt`. An out-of-range offset or the unknown-local-offset marker `-00:00` is rejected, rather than used to move a publication before the cutoff. This is Fundlix's input rule; see [RFC 3339 §4.3](https://www.rfc-editor.org/rfc/rfc3339#section-4.3) for the original `-00:00` convention. A known announcement or publication instant cannot be later than the recorded retrieval instant of that version. Later retrieval is still valid for reconstructing an earlier historical cutoff: it is recorded provenance, not a substitute for publication. A missing record stays absent. Simultaneous conflicting versions return ambiguous. A published blank can retain its locator with null value. Malformed inputs can raise FUND_DATA_INVALID_CONTRACT. Use one confirmed source per series, and supply an entire snapshot for each revision.

| SDK function | Input and scope |
| --- | --- |
| `selectFundProfile(query, versions)` | Specify on, knownBy and either name or exact fund identity plus currency. Keep parent, listing, feeder target, share inception and contract benchmark separate. Current-only terms must carry their documented effective day. Reported fee components, all-in charges and transaction charges stay separate. Name collisions return candidates. When co-latest disclosures of the same identity disagree on a display name, a lookup by either name retains all tied candidates as ambiguous. A uniquely newer name supersedes the older name. |
| `readFundSeries(query, fundRows, benchmarkRows)` | Provide the applicable profile and inclusive from, through and knownBy, up to 366 days. Each metric has an independent daily timeline with eligible history. A `CN-OTC` share with `listedAs: null` cannot have a numeric secondary-market `raw-price`; leave a gap or supply null. Read a target ETF under its own listing identity, never as the feeder’s market price. An OTC NAV is not a traded price. A numeric `raw-price` for a listed fund must be strictly positive; represent an unavailable or suspended price as null. Missing event records do not establish zero distributions. Cash ex-date, split direction, factor direction, per-share scale, original currency, adjustment and income flags are supplied by the source. Benchmark levels must match the contract id, return basis and, if disclosed, benchmark currency. A CNY-denominated fund can track a USD benchmark. If the stated benchmark is already converted into CNY, raw USD points are not a substitute. An unknown contract currency stays unknown; the reader retains each row’s reported currency and does not perform FX conversion. Composite contracts preserve disclosed components only. |
| `readFxSeries(query, rates)` | Select a pair, rate type and usage. USD/CNY means CNY per stated number of USD. CNY/USD remains in the original direction. Retain the quote scale, fixing, zone, currency of disclosure, conversion and hedge metadata. A reference fixing does not establish a fund conversion price. For fund conversion, use the exact rate-type label disclosed by the profile, when present. A different label leaves the conversion row missing, without asserting that the rates are economically different. The source quote remains in the cutoff-eligible history. No alias mapping or FX calculation is performed. |
| `readCsi300PE(query)` | Read published 000300.SH PE-TTM for 60 previous complete months by default. Use the last SSE session only when all later days of the month are confirmed closed. Unknown calendar days block fallback. Negative values and unknown methodology are retained. Groups separate source, revision, aggregation and loss treatment. |
| `readIndexWeights(query, files)` | Use the profile's tracking index. Select the latest announced file effective on the requested date and still within its inclusive validity window. Corrections retain earlier versions for that effective date. Each file states its denominator, original units, coverage and market-qualified identifiers. No fund portfolio is required. No missing security is assigned a weight. |
| `mapWindCloses(query, projection)` | Provide a Wind host projection, retrieval time and independently verified listing currency and citation. Only one SH or SZ code, up to 31 inclusive days and unadjusted MATCH daily closes. Request-only identity stays request-only. Missing days do not imply suspension or holiday. Missing quotes require a valid array; a malformed row container is invalid input, not a missing observation. No credentials, connection or fallback. |
| `readMarketCalendar(query, sessions)` | Supply explicit exchange-local days for SSE or NYSE, coverage, IANA zone, local closing time and announcement timestamps. The last announcement visible at knownAt wins. Uncovered dates remain unknown. No weekday inference. |
| `readNavDisclosures(query, records)` | Read actual publication timestamps by confirmed fund and valuation day. Missing publication times cannot establish availability at a timestamp. A null rule does not imply T+1. |
| `readChinaCpi(period, knownBy, rows)` | National all-items year-on-year and month-on-month percentage changes with independent comparison months, base years, classification and version histories. No index levels or long-term assumptions. |
| `readConsumption(query, rows)` | Exact region identifier and administrative level, year, urban/rural scope, classification, frequency and population basis. Totals and categories preserve housing inclusion and imputed rent evidence separately. No per-household conversion or local rent estimate. |
| `readWage(query, rows)` | Exact region, level, year, employer population, classification, industry, occupation, statistic, tax treatment and measure. Null industry or occupation denotes an aggregate row, never a wildcard. Annual wages use CNY. Nominal and real growth use percent. No joining marginal tables. |

**FX quote availability is not confirmation of a fund conversion price.** `status: "available"` means a non-null quote was selected within the cutoff under the documented pair, rate-type and usage rules. The reader retains but does not compare its fixing or time zone with the profile. Check the selected `row.fixing` and `row.timeZone` against `profile.fx?.fixing` and `profile.fx?.timeZone`. For example, a disclosed 16:00 Shanghai fixing is not confirmed by 09:15 Shanghai or 16:00 New York, even with a matching rate-type label. Unknown disclosure fields leave the comparison unverified; matching literal labels alone do not establish an actual fund conversion. Preserve eligible history without falling back to an older matching revision. No alias mapping, time-zone translation or FX calculation is performed.

**Full-year statistics are not year-to-date figures.** For numeric annual consumption, wage and wage-growth records, 1.6.4 rejects disclosure dates before December 31 of the reference year. Version 1.6.3 does not enforce this boundary. December 31 is the earliest possible date in this day-level check, not the assumed release date: use the source's actual publication date. For example, China's NBS reported [first-half 2025 per-capita consumption](https://www.stats.gov.cn/sj/zxfb/202507/t20250715_1960406.html) of CNY 14,309 and [full-year consumption](https://www.stats.gov.cn/sj/zxfb/202601/t20260119_1962321.html) of CNY 29,476. Do not label a half-year figure or a forecast as annual actuals. Monthly observations and explicitly blank cells keep their prior meaning.

**Unit NAV and share currency.** For `readFundSeries`, pass unit NAVs in the selected profile’s currency. A CNY share’s unit NAV and a USD-equivalent figure must not become consecutive points on one NAV line. Version 1.6.4 rejects a different denomination with `FUND_DATA_INVALID_CONTRACT`; 1.6.3 does not check for this mismatch. Both the profile and each fund row require an explicit currency. No FX conversion is performed. A market price or dividend payment retains its own stated currency; a benchmark retains its contract denomination.

**Wind close vs. a bar still forming.** The [Wind fund contract](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/fund.md#get_fund_kline) describes an aggregate for each requested period. The `wind-fund-daily-close@1` projection has a date and a price but no final-close or publication timestamp. A numeric bar from the Shanghai calendar day of `retrievedAt` is therefore returned as `missing` with `value: null`, including after normal trading hours. Only dates with a withheld numeric bar appear in the optional `unconfirmedCloseDays` list; a missing bar does not establish a holiday or suspension. Prior-day quotes remain as reported at retrieval, not evidence of when they became public. This projection does not contact Wind, infer a session schedule, or turn HiThink’s forward-adjusted result into a comparable close.

The host owns returns, FX translation, valuation ranks, exposure differences, financial decisions and scheduling. See [provider boundaries](PROVIDERS.md) and the [source checks](https://github.com/hpoenixf/fundlix-data/blob/main/RESEARCH-CHECKS.md).

### SOFR as known at a cutoff / 截止时点可知的 SOFR

`readSofr(on)` and `fundlix-data sofr --on DATE` still query the effective day.
For a vintage, use `await readSofr(on, { asOf, history })` or the synchronous
`selectSofrAsOf(on, asOf, history)`. Both run locally. Missing evidence returns
`value: null` with a reason, never the current observation. The CLI prints that
result and exits 1 when missing. Cutoffs are inclusive. For an effective day
before 2018-04-02 the as-of reader returns `missing/before-series-start`, even
when a caller supplies a ledger: the [New York Fed records the first official
fixing](https://www.newyorkfed.org/markets/opolicy/operating_policy_200212) as
effective April 2 and published April 3, 2018. Earlier indicative observations
are not official fixings. This boundary does not establish an intraday timestamp. A supplied publication must be after the effective
calendar day in America/New_York. This is a necessary date-level check, not a
claim of the official business-day schedule or exact intraday publication time.

For this SOFR ledger, `revision` means a revision of the **published rate** on the
initial publication day in New York; it is not a later historical recalculation.
In its [April 16, 2018 statement](https://www.newyorkfed.org/markets/opolicy/operating_policy_180416),
the New York Fed described an input error but did not revise the previously
published SOFR values. A later research estimate must not replace those
historical values. Neither an expected release hour nor an effective date is
proof of a particular version's publication timestamp.

Save this fictional ledger as `history.json`. No provider attestation is implied.

```json
{
  "on": "2025-03-07",
  "source": "https://example.org/ledger",
  "completeThrough": "2025-03-11T00:00:00Z",
  "retrievedAt": "2025-03-11T00:01:00Z",
  "versions": [
    {"id":"v1","kind":"initial","publishedAt":"2025-03-10T08:01:00-04:00","value":"4.34","reference":"https://example.org/original"},
    {"id":"v2","kind":"revision","publishedAt":"2025-03-10T14:33:00-04:00","value":"4.36","reference":"https://example.org/revision"}
  ]
}
```

```sh
fundlix-data sofr --on 2025-03-07 --as-of 2025-03-10T13:00:00Z --history history.json
```

This returns 4.34 percent. Each ledger covers one effective day, one initial
publication and up to 63 corrections. The caller must document complete coverage
through the cutoff and provide HTTPS references without credentials, query or
fragment. Retrieval can occur later. No history, a revision alone, or incomplete
coverage cannot establish an earlier rate. An earlier cutoff than the initial
publication returns `not-yet-published`. Use ISO timestamps with seconds, optional
1–3 fractional digits and Z or a numerical offset. Append `[America/New_York]`
to validate New York wall time and its offset across DST transitions.

生效日、首次公开、修订公开和抓取时间分别保留。版本记录由调用方提供，须能证明截至查询时的完整性。未提供时不请求最新值。上例为合成数据，不代表真实利率或供应商历史留存能力。

On 2026-12-19 UTC the [NY Fed 2025-03-07 response](https://markets.newyorkfed.org/api/rates/secured/sofr/search.json?startDate=2025-03-07&endDate=2025-03-07)
contained one row with effectiveDate and revisionIndicator, without separate
publication timestamps or a version ledger. The [revision policy](https://www.newyorkfed.org/markets/reference-rates/additional-information-about-reference-rates)
does not supply those timestamps. This check covers only that response.


### CSI 300 owner snapshot contract (no transport)

`csi300OwnerContract` describes one documented snapshot request for `000300.SH`; it does not send it. `inspectCsi300Snapshot(on, knownAt, evidence?)` checks an **already normalized, privately authorized host projection**, not a vendor wire response. Supply a UTC cutoff and local Shanghai trade date/time from the response; if retrieval was after cutoff, no value is returned. Publication time is unknown. Only `response-confirmed` index identity and an explicit point unit qualify; never infer a final close from the clock or reuse an older quote as today's. A synthetic positive is labelled `sample-only`. No authorized read yields `unavailable/no-index-read`. The SDK quarantines levels outside [1, 1,000,000) points as `unverified-level-scale`: a broad check around the documented 1,000-point index base, not a claim that every price inside it is valid or that the index cannot exceed it. An optional `dayChange: {unit: "percent", value: "-1.25"}` carries the reported signed daily change only if that unit was confirmed; missing is null, not zero. This narrow slice reports a single index, **not** all-A-share breadth, turnover, any individual holding or a public feed.

### Major China index owner snapshots (no transport)

`majorIndexOwnerContracts` describes three further common benchmarks: SSE Composite (`000001`, SSE), Shenzhen Component (`399001`, SZSE) and ChiNext (`399006`, SZSE). Each is a distinct identity and coverage, not a market-wide observation. In particular the SSE Composite includes eligible SSE stocks and depositary receipts; it is not an A-share-only turnover universe. The existing CSI 300 contract and response shape are unchanged.

`inspectMajorIndexSnapshot(id, on, knownAt, evidence?)` uses the same cutoff, unit, session and scale validation as `inspectCsi300Snapshot`. Valid IDs are `sse-composite`, `szse-component` and `chinext`. The host supplies a normalized `wind-major-index-snapshot@1` evidence object with the **response-confirmed** official numeric `indexCode` and `exchange` in addition to the same source, point unit, trade date, clock, retrieval time, explicit session and optional percent-labelled daily change. A different code or exchange, an ETF, or an identity obtained only from the requested name is unavailable. A synthetic row stays `sample-only`. Run each requested index independently rather than falling back from one index to another; an unavailable index is not a zero. Index levels never constitute a cross-venue total or a count of advancing and declining stocks.

This checkout adds a read-only discovery entry `route wind-major-index-snapshots`. It only describes the existing Wind owner contract; it performs no vendor read or credential lookup. See the [provider decision](PROVIDERS.md#major-china-index-snapshots-contract-only) for the official identity and field contracts. A valid source projection is not evidence of a real live entitlement, publication time or permission to redistribute outputs.

### Index constituent breadth owner contract (no transport)

`indexBreadthOwnerContracts` describes the existing four index identities (`csi300`, `sse-composite`, `szse-component`, `chinext`) and the documented advancing, declining and unchanged constituent count fields. `inspectIndexBreadth(id, on, knownAt, evidence?)` checks a normalized `wind-index-breadth@1` owner projection with explicit `unit: "constituents"`, `constituentScope: "index-constituents"`, confirmed index identity (CSI 300 `windCode`, otherwise official numeric `indexCode` plus `exchange`), same source and session/cutoff evidence as the index price projection. Counts are nonnegative safe integers or null. A confirmed zero is not missing; all three absent is unavailable. `allCountsReported` identifies presence of all three fields, not full constituent membership, and a partial snapshot never invents a missing count. Price is not required to inspect breadth. A synthetic snapshot remains sample-only.

These are counts within the queried index, not the entire A-share market. Overlapping indices must not be added together. No aggregate market count, turnover, actual publication time, live entitlement or provider read is claimed. Offline route discovery is `route wind-index-breadth`; actual owner data remains privately authorized and separate from this package.
