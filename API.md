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
