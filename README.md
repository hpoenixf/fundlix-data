# Fundlix Data

[中文指南](README.zh-CN.md) · [Developer docs](https://fundlix.net/developers/data/) · [Connect a source](CONNECT.md) · [MCP guide](MCP.md) · [Changes](CHANGELOG.md) · [2.0 roadmap](https://github.com/hpoenixf/fundlix/issues/481) · [Contribute](https://github.com/hpoenixf/fundlix-data/blob/main/CONTRIBUTING.md)

**Read a financial observation with its source, date and units intact, without confusing a closing price with unit NAV.**

Run the published 1.8.0 sample in an empty directory with a supported Node.js version and npm. The first download needs network access; the sample runs offline without an API key, model or database. For an unreleased source checkout, build and install its local tarball instead.

```sh
npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data
```

Excerpt from the actual JSON:

```text
"metric": "unit-nav",
"currency": "CNY",
"unit": "currency-per-share",
"value": "1.2345",
"observedOn": "2028-02-29",
"provider": "fixture",
"reference": "synthetic:unit-nav"
```

This is a synthetic unit NAV, not a live market quote.

![Synthetic SSE 510300 on 2028-02-29: NAV 1.2345 CNY per share from synthetic:unit-nav, and close 1.3200 CNY per share from synthetic:daily-close. 2028-02-28 NAV is missing, with observation null, not zero.](assets/data-provenance.en.svg)

The default query reads only unit NAV. Another row in the same bundled fixture holds closing price (`close`); it is not the same metric. A date without an exact observation is `missing` with `observation: null`, not a measured zero.

<details>
<summary>Inspect the fixture and reproduce the missing date</summary>

```sh
npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data --example > sample.json
npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data --input sample.json --from 2028-02-28
```

The first command saves the same synthetic fixture (including the close row). The second returns a missing NAV on February 28 and an available NAV on February 29. This demo never contacts a data vendor. Separately, [the provider guide](PROVIDERS.md) distinguishes official public sources from vendor data that needs authorization.

</details>

<details>
<summary>Versions, supported Node.js releases, and project installation</summary>

Version 1.8.0 supports Node 22.23.2–22.x, 24.12.0–24.x, 25.9.0–25.x and 26.15.1–26.x. No Fundlix runtime, interface or account is needed.

1.8.0 adds offline [exact interval endpoints](API.md#check-two-exact-fund-interval-endpoints), [annual fee declarations](API.md#read-an-explicitly-supplied-fund-fee-announcement), and [whole holdings reports](API.md#read-a-supplied-fund-holdings-disclosure-without-inventing-coverage). The existing CLI and MCP local dataset now expose the same [fund-column basis check](API.md#use-the-same-basis-check-through-the-local-cli-or-mcp). These operate on supplied evidence, not live market-data permissions or investment calculations. [Changes](CHANGELOG.md#180).

1.7.0 adds an offline [fund-column basis check](API.md#check-whether-two-fund-data-columns-can-be-compared) and shares the same definitions in MCP discovery. Compare NAV, prices, cash distributions and benchmark levels without treating cumulative NAV as reinvested return, guessing unknown adjustments or counting income twice. The MCP help and session instructions distinguish enabled public reads from the default offline service. [Changes](CHANGELOG.md#170).

1.6.4 distinguishes a missing NAV in the provider’s monthly window from a missing disclosure, checks snapshot valuation dates, and makes historical SOFR replay available offline in MCP. [Changes](CHANGELOG.md#164) lists the remaining data limits.

In 1.6.2, the [MCP sample catalog](MCP.md) gives you a complete dated query to run offline. An [Alpaca history request](CONNECT.md#130--alpaca-basic-history) now tells you whether your key pair was missing locally or the provider refused it.

Version 1.6.0 adds opt-in CPI-U to MCP and rejects stale history cursors, malformed Wind rows and later SOFR recalculations mislabelled as published revisions. See [Changes](CHANGELOG.md).

Version 1.5.0 expands offline source discovery and MCP read-only capability hints, and strengthens cancellation, publication chronology and ambiguous disclosure handling. See [Changes](CHANGELOG.md) for limits and evidence.

Version 1.4.0 adds dated research inputs, point-in-time SOFR selection, and an offline source and access guide. MCP clients may send standard request metadata.

Version 1.3.0 adds Node 25.9 support, optional Alpaca IEX daily bars and a separate forward-adjusted ETF reader for HiThink. See the [API guide](API.md) for price conventions and access requirements.

Version 1.2.0 introduced the `fundlix-data-mcp` stdio server. It exposes discovery, descriptions, the synthetic offline example and caller-supplied local observations. It makes no network requests by default and has no MCP SDK runtime dependency. An explicit `--public-sofr` flag enables only the public New York Fed SOFR series. See the [MCP setup and tool contract](MCP.md).

For AI clients, the separate `--public-cpi-u` flag enables only the BLS CPI-U monthly index; it can be combined with `--public-sofr` or used alone. Default MCP remains offline. See [MCP setup](MCP.md#public-cpi-u).

In your project, install the current stable release from npm. `--save-exact` records the resolved version in your dependencies.

```sh
npm install --save-exact --ignore-scripts @fundlix/data@latest
./node_modules/.bin/fundlix-data
```

For a reproducible example, run `npm install --save-exact --ignore-scripts @fundlix/data@1.8.0` instead. Installation needs npm access; the demo does not. For an unpublished checkout, build the source and install its local tarball instead.

The sample selects a synthetic unit NAV of `1.2345` for 2028-02-29. Check the metric, observation date and source together: the closing price in the same fixture is **not** the NAV. This command makes no vendor request. Live HiThink NAV reconciliation with the fund manager is still pending.

Need a research report rather than a data row? Start with [Fundlix](https://github.com/hpoenixf/fundlix). To assess a saved answer, use [Fundlix Eval](https://github.com/hpoenixf/fundlix-eval); to check evidence for a code change, use [Agent Engineering Suite](https://github.com/hpoenixf/agent-engineering-suite). None is needed to query Data.

</details>

## US rates, CPI and closing prices (1.1)

Install Data in your project as shown above before running these follow-on commands. The first two reads are public. The other commands need your host to inject `FRED_API_KEY`, `TWELVE_DATA_API_KEY` and, for the comparison, `ALPHA_VANTAGE_API_KEY`. Use a recent completed session within the last 100 trading days. See the [API guide](API.md) for listing and access limits.

```sh
npx fundlix-data sofr --on 2025-01-02
npx fundlix-data cpi-u --month 2025-01
npx fundlix-data fred-dgs10 --live 2025-01-02 --vintage 2025-01-06
npx fundlix-data us-close --live twelvedata SPY 2026-12-15
npx fundlix-data compare-us-closes --live SPY 2026-12-15
```

SOFR uses the effective day. CPI-U is a monthly index. FRED vintage selects a historical data version. The comparison preserves both USD closes and their exact difference. Specify `--tolerance 0.01` only when an absolute difference of up to one cent is acceptable. Missing data and conflicts exit 1. No interpolation or retry occurs.

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

## Use your own data

Export a synthetic query, replace its observations with a local JSON array or compare them. The inputs are local and capped at 128 KiB each. No plugin code runs from a file. A source can also be an application callback passed to `readFund(query, source, {signal})`. It receives the frozen query and an optional AbortSignal. The host owns its credentials.

```sh
npx fundlix-data --example > sample.json
node -e "const row = require('./sample.json').observations[0]; row.source.provider='local'; row.source.reference='synthetic:other'; row.value='1.2346'; console.log(JSON.stringify([row]))" > rows.json
npx fundlix-data --input sample.json --source rows.json
npx fundlix-data --input sample.json --compare rows.json --tolerance 0.0001
```

The replacement returns 1.2346. The comparison retains both values with a difference of 0.0001. The default tolerance is zero. Only a match exits with code 0 in comparison mode. Missing or late disclosures yield incomplete results. Request-only identities stay unverified. The library never falls back to another provider. Use `compareFundObservations(query, firstRows, secondRows, tolerance)` for the same checks in ESM. Synthetic input remains labeled. For cumulative or adjusted NAV, the optional `measurementBasis: "unverified"` warning identifies missing adjustment/income methodology; a numeric match alone is not proof of comparable measurement.

## A dated history

After creating `sample.json`, run `npx fundlix-data --input sample.json --from 2028-02-28`. The 28th is missing. The 29th reports a unit NAV of 1.2345. Use `selectFundHistory(query, rows, from)` from ESM for the same calendar-day results and the most recent available row. The package keeps zeros distinct from gaps and hides values published after a cutoff.

See the [1.x API and error codes](API.md) and [manager disclosure check](https://github.com/hpoenixf/fundlix-data/blob/main/RELEASE.md). Existing 0.2 imports and fixture schemas still work.

## Build from source

Use Node 22.23.2+, 24.12.0+, 25.9.0+ or 26.15.1+ within each major. Node 25 compatibility starts with 1.3.0. [Node 25 reached end of life](https://github.com/nodejs/Release/blob/main/schedule.json) on 2026-06-01. Prefer a maintained LTS release for new installations.

```sh
git clone https://github.com/hpoenixf/fundlix-data.git
cd fundlix-data
npm ci --ignore-scripts
npm test
npm run verify:package
tarball="$PWD/$(npm pack --ignore-scripts)"
mkdir ../fundlix-consumer && cd ../fundlix-consumer
npm init -y
npm install --offline --ignore-scripts "$tarball"
./node_modules/.bin/fundlix-data
```

The last command reads only a bundled synthetic example. It distinguishes the same ETF’s NAV and close. Missing observations remain missing.

## No key

```sh
./node_modules/.bin/fundlix-data boc-usd-cad --on 2026-12-16
./node_modules/.bin/fundlix-data check-eur-usd --on 2026-12-16
```

The first command reads CAD per USD from [Bank of Canada Valet](https://www.bankofcanada.ca/valet-api-how-to/). The second compares USD per EUR at four decimals on the [ECB](https://data.ecb.europa.eu/) and [Bundesbank](https://www.bundesbank.de/en/statistics) channels. Both distribute the same ECB fixing. A conflict preserves both observations. Missing or failed reads do not substitute another date. The local wait ends after 12 seconds per channel, even if an adapter ignores its abort signal; a late response is discarded. The deadline does not prove remote processing stopped. If your Node version supports it and your network requires a trusted proxy, opt in with `NODE_USE_ENV_PROXY=1`.

For US filings, configure an approved contact in `FUNDLIX_SEC_USER_AGENT` per [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) and run `./node_modules/.bin/fundlix-data sec-edgar --issuer AAPL --period-end 2025-09-27`. The reader uses a per-instance 15-minute cached response. Conflicting annual comparisons require review.

## Already authorized for HiThink or Wind

Verify your personal entitlement in [HiThink](https://fuyao.aicubes.cn/admin/) and configure `HITHINK_FINANCE_API_KEY` in the local host secret store. Verify the complete identifier, class, currency and day with the manager before replacing the placeholder.

```sh
./node_modules/.bin/fundlix-data hithink-nav --live VERIFIED_THSCODE A 2026-12-16 CNY
```

The exact-date read uses the last month of unit NAVs. No exact row in that window does not mean the fund never disclosed a NAV for the day. An absent key returns `forbidden` before any request. No raw provider response or key is returned. See [holdings and cutoffs](README.zh-CN.md). Wind users can use the [existing Fundlix CLI](https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.zh-CN.md) with their own `WIND_API_KEY` after checking [Wind permissions](https://www.wind.com.cn/portal/zh/ClientApi/index.html). A closing price cannot answer a NAV question.

## No vendor access yet

Stay with the offline demo or public FX commands. People and coding agents should report the exact date, provider, status, unit and identity evidence. Only the account holder may sign in, authorize, pay or revoke credentials. Remove the local secret and revoke it with the provider to disable access. Never paste a key into chat, logs or commits.

## Usage and maintenance

MIT covers the code. Attribute each source and check the [Bank of Canada terms](https://www.bankofcanada.ca/terms/), [ECB copyright notice](https://www.ecb.europa.eu/services/disclaimer/html/index.en.html), and the original provider terms before reuse. For paid services give prior notice that Bank of Canada data is freely available. No redistribution, model transfer or cross-user caching of licensed data is enabled. Only synthetic input is bundled.

The Fundlix maintainers own this repository. Before publishing, verify npm scope ownership, review the packed file list, record the source commit and integrity, then install the exact registry version in a clean project. Keep the host on its existing reader until the verified version passes its CLI tests. Roll back by restoring the previous dependency pin and lockfile.

## Monthly OTC unit NAV

With personal authorization, run `./node_modules/.bin/fundlix-data hithink-month --live VERIFIED_THSCODE A CNY`. The response keeps the latest available dated value and each reported day, including missing values. The [research instructions](https://github.com/hpoenixf/fundlix-data/blob/main/skills/fund-nav-research/SKILL.md) explain how to compare with a manager disclosure.

The ESM function `readHiThinkNavMonth` also accepts `checkSnapshot: true` to make one extra discovery read. In 1.6.4, only a snapshot for the same fund and NAV date can confirm or disagree with the monthly value. A missing or different NAV date returns `unverified`; the snapshot never replaces the monthly series. On npm 1.6.3, the snapshot check compares values without checking the date. All HiThink reads have an 8-second timeout per attempt, at most two active operations per module instance and no response cache. Excess requests return `busy`. The default is no retry. With `retryRateLimit: true`, a per-second rate limit allows one retry after one second. Pass an AbortSignal as `signal` to cancel. Daily limits, authorization failure and timeouts stop immediately. See the [provider policy](https://github.com/hpoenixf/fundlix-data/blob/main/PROVIDERS.md).

See the [dated manager disclosure checks](README.zh-CN.md#来源核对记录) for feeder classes, their target ETF, QDII valuation dates and two reported weights. These historical checks do not verify vendor access. See the [1.3.0 API](API.md#readers-added-in-130) and [provider decisions](PROVIDERS.md) for optional snapshot checks, adjusted ETF history, Alpaca and Yahoo Finance.

## Inspect versioned research inputs

After building this checkout, run `node examples/research.mjs` to inspect [synthetic local records](examples/research-inputs.mjs). The [SDK guide](API.md#local-research-from-versioned-disclosures) covers share terms, original NAV and benchmark histories, FX quotes, index files, Wind close projections, calendars and Chinese public statistics. The output keeps publication and effective dates, revisions and gaps separate. No provider account is needed for this walkthrough.

## Claim a starter issue

Comment `claim` on an open, unassigned `good first issue`. Start when your name appears under Assignees. Each person can hold one open starter in this repository. The first eligible request processed wins; an old claim comment does not reserve the issue. Assigned issues, issues with linked work, and tasks without the starter label are not assigned automatically.
