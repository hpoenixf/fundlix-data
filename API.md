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
- A `FundSource` is an array of at most 256 rows or a trusted application function `(query, signal) => rows` that may be async. Only the normalized frozen query and optional cancellation signal reach the function. Keep secrets in its closure and use public references in rows. The application controls network access, deadlines, credential isolation and source authorization. Pass the signal through to stop underlying I/O.
- `readFund(query, source, {signal})` reads one selected source. There is no automatic retry or fallback. `selectFundObservation(query, rows)` performs the synchronous selection. Both yield a `FundObservationResult` with schema `fundlix-fund-observation-result@1`. An exact row with an available value may be used. Other statuses are `missing`, `forbidden`, `stale` and `not-yet-disclosed`. The observation is null if no row matches. Non-available observations carry a null value.
- With a cutoff, the day of disclosure must be known and no later than the cutoff. Retrieval time alone does not establish disclosure. Use UTC ISO timestamps with milliseconds for retrieval and YYYY-MM-DD calendar dates for observations and disclosures.
- `selectFundHistory(query, rows, from)` yields a `FundHistory` with schema `fundlix-fund-history@1`. It returns one result per calendar day from `from` through `query.on` inclusive, up to 366 days. `latestAvailable` is the most recent usable row in the range or null. A missing final day remains missing. A series must use one provider, currency and identity evidence level. A local source file can be used with `--input sample.json --source rows.json --from 2028-02-28`.
- `compareFundObservations(query, leftRows, rightRows, tolerance)` yields a `FundComparison` with schema `fundlix-fund-comparison@1`. The tolerance is an absolute decimal string in the same units, default `"0"`. Results are `match`, `conflict`, `incomplete`, `incomparable` or `unverified`. The two identity records, currency and disclosure cutoffs determine comparability. A match between two channels does not prove independent origin. Holdings without a constituent identifier cannot be compared or treated as a time series.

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
| `readCpiU(month)` | [BLS CUUR0000SA0](https://data.bls.gov/timeseries/CUUR0000SA0), all urban consumers, US city average, all items, unadjusted index (1982–84 = 100). Selects year and month from the public v1 rolling window. Returns requestedMonth and observedMonth. Missing can mean outside that window. No annual average or percentage change is substituted. |
| `readUsClose(provider, symbol, on, {apiKey})` | Choose `alphavantage` or `twelvedata`. Symbols are IBM, SPY, IVV, VOO and QQQ. These US listings are denominated in USD. Alpha Vantage compact daily returns up to the most recent 100 sessions, so a missing date may be outside the window. Twelve Data uses adjust=none and the next midnight as exclusive end. It must confirm USD, venue, interval, symbol, time zone and date. Alpha Vantage confirms the symbol and time zone. Its currency and venue rely on the supported listing. |
| `compareUsCloses(symbol, on, {alphaVantageKey, twelveDataKey, tolerance?})` | Requires both credentials before making either request. Two concurrent reads. The absolute USD difference is computed in decimal, with up to 12 fractional places. The default tolerance is "0". Outputs match, conflict or incomplete, and exits 0 in the CLI only for match. Retains both results when dispatched. A quote agreement does not establish independent upstream feeds. |

All readers accept optional `signal` and a trusted `fetchImpl` in their options. Each read makes at most one GET to a fixed origin, rejects redirects, disables cache, limits decoded bytes to 128 KiB and sets a 20-second abort signal. The transport must honor cancellation. Keep request URLs and authorization headers out of logs, instrumentation, model context and returned source links. FRED and Alpha Vantage use secret query parameters on the provider request. Twelve Data uses an authorization header.

Missing credentials return forbidden without sending a request. Other failures include missing, invalid-response, rate-limited, unavailable, timeout and cancelled. A provider may report access or quota failures as general HTTP errors. A missing value does not certify a market holiday. These historical series have no freshness guarantee. Check the requested period, vintage and source before use. No shared cache, automatic fallback, retries, model transmission or trading actions.

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

## Readers added in 1.3.0

- `readAlpacaClose('IVV', '2025-06-12', { keyId, secret })` reads one raw IEX daily bar. The same symbol allowlist as `readUsClose` applies. The timestamp is the bar start at New York midnight, not the closing auction time. An absent bar stays missing. A request for today or later returns missing with reason `historical-only` locally. The feed does not represent consolidated trading, so it is excluded from `compareUsCloses`.
- `readHiThinkAdjustedCloses({ thscode, from, through, apiKey })` accepts one verified SH or SZ ETF identifier and up to 31 inclusive calendar days in Shanghai. It returns only reported days, with null for an explicitly missing close. Currency is unknown. The separate result has basis `close-forward-adjusted` and cannot be passed as an unadjusted observation. No Wind request is made.
- Append `--check-snapshot` to `hithink-month --live VERIFIED_THSCODE A CNY` to request one extra snapshot when a dated value exists. Only the monthly series supplies valuation dates. A different or unverified snapshot leaves the series intact.

## Local research from versioned disclosures

Build the checkout with `npm ci --ignore-scripts && npm run build`, then run `node examples/research.mjs`. The [example](examples/research.mjs) imports the public SDK. The [inputs](examples/research-inputs.mjs) are synthetic. The same files ship with the package under `examples/`. None of these functions fetch data or read files. Supply normalized objects from permitted local records. Retain the inputs with the result to reproduce a report.

Each input snapshot carries a source reference, revision, disclosure date and UTC retrieval timestamp. All fields in a snapshot share its provenance. Use a new version when terms change. Never combine facts from different disclosures under one reference. The caller supplies verified trading dates and the applicable product terms. Dates are ISO calendar days in the source's market. A later retrieval can document an earlier publication. It cannot establish that a value was public earlier. Invalid contracts throw `FUND_DATA_INVALID_CONTRACT`. Comparisons that cannot be supported return `incomparable` with a reason. Percentages use 5 for 5%. Reported differences use percentage points. Numeric calculations use JavaScript numbers rounded to ten decimal places at output.

### Product terms and fees

`selectFundProfile({fund, currency, on, knownBy}, versions)` uses the existing market, code and share class identity. A name lookup uses `{name,on,knownBy}` and returns candidates when ambiguous. The newest effective version disclosed by the cutoff wins. Equal-date conflicts require review. Future terms do not fill historical gaps. For a current-only file, set effectiveOn to its documented as-of date. Keep share inception, parent, listing, feeder target, tracked index and the original contractual benchmark separate.

The example compares two shares on the same day. Annual components total 0.6% and 0.9%. Reported all-in fees take precedence over the component subtotal. A missing component leaves that subtotal unknown. Subscription and redemption charges stay separate. No investment amount or holding period is assumed.

### Calendar-year returns and currency

`compareAnnualReturns(input)` requires a profile covering the full period and explicit closing dates from a calendar for the previous and current December. Supply the contract index identifier, currency and price, gross total-return or net total-return basis. Composite contracts are unsupported. A tracked index cannot fill a missing benchmark. For a change of contract during the year, do not submit one profile as covering both regimes.

For unit NAV, list every per-share cash distribution after the opening date through the closing date. An empty array asserts no distributions. The example holds cash without reinvestment, taxes or charges. (102 + 3) / 100 − 1 gives 5%. The benchmark gained 4%, leaving +1 percentage point. Adjusted NAV already reflects distributions and rejects an additional cash list. The output retains both sides and revision identifiers under `fundlix-annual-comparison@1`. The difference is a period return gap, not annualized tracking error.

For a single unhedged USD benchmark and CNY share, supply verified FX policy, fixing time, time zone, quote direction and rate type. Dates must match both series. Normalize to CNY per USD. A USD gain of 10% and a change from 7 to 6.65 produce 10% − 5% − 0.5% = 4.5%. The example fund earned 5%, so 0.5 percentage points remain unexplained. A CNY contract uses its CNY return directly, with no second conversion or inferred attribution.

### CSI 300 month-end PE

`rankCsi300PE(input)` takes 1–60 completed months before the cutoff month, default 60. Supply the last trading day of each month separately from the observations. No earlier quote fills a missing month end. Only CSI 300 (`000300.SH`) PE-TTM with a known aggregation and loss treatment qualifies. Changing methodology starts a new series. A missing or ambiguous current month gives no rank. The rank includes the current value and all ties. For 8, 10, 12, 10, three of four values are at most 10, or 75%. Only four months are covered in this example, so this is not a five-year estimate.

### Historical weights

`compareIndexWeights(input)` uses the profile's tracking index and the exact fund report date. Each file has a publication date, effective day and inclusive last valid day. A later announcement does not take effect early. An expired replacement cannot reactivate an older file. Use stable security identifiers qualified by market, independent of display names. Normalize the denominator only when justified by both sources. The example uses synthetic weights on the same net-asset basis. 6% versus 4% gives +2 percentage points.

A successful `readHiThinkHoldings` result supplies holdings, coverage and reportPeriodEnd after independent confirmation of the fund, currency and source. Historical rows with unknown publication or denominator cannot support the comparison. Complete snapshots require weights totaling 100% within 0.000001 percentage points. Absence means zero only for a complete side. A partial side leaves absent securities unknown and never supports a full portfolio deviation.
