# Read permissions and retention

This is the behavior of the library, not a grant of data rights. The library has no model transport, disk cache, shared credential store or redistribution endpoint. No raw API payload is included in the package. Consumers must obtain any further permission independently.

| Source | Purpose and access | Retention in this library | Downstream use |
| --- | --- | --- | --- |
| [HiThink](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/README.md) | Explicit personal entitlement for NAV or disclosed positions, fixed GETs only | No cache, no stale fallback | No model transfer, sharing or redistribution. Retention rights unknown. |
| [Wind](https://www.wind.com.cn/portal/zh/ClientApi/index.html) | Separate host client and user entitlement | No Wind access or cache in this package | Not enabled |
| [SEC](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) | Identified fair-access reads, Apple annual sales only | Reader-local memory, 15 minutes of freshness, discard the reader after use | Preserve original filing attribution, no redistribution enabled |
| [Bank of Canada](https://www.bankofcanada.ca/terms/) | Explicit daily indicative exchange rate | None | Credit source and explain modifications. Give prior notice of free availability for paid services. |
| [ECB](https://www.ecb.europa.eu/services/disclaimer/html/index.en.html) and [Bundesbank](https://www.bundesbank.de/en/statistics) | Same dated ECB fixing through two channels | None | Identify the ECB and distribution channel. No data archive bundled. |

Set keys in a local secret store only. Disable reads by removing credentials and revoke them at the vendor. Do not place keys in user-facing URLs, command arguments, tests, CI logs, assistants or guest sessions. The host must isolate accounts. No automatic provider switch or paid upgrade occurs.

## US reference data and market data

- [FRED terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html) require distinct application keys, user authorization, notice and review of rights for each series. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.
- Public requests use [BLS v1](https://www.bls.gov/developers/api_signature.htm) and [New York Fed reference rates](https://www.newyorkfed.org/markets/reference-rates/sofr). Cite the publisher, series and observation period. Check revision and republication policies separately.
- [Alpha Vantage](https://www.alphavantage.co/terms_of_service/) and [Twelve Data](https://twelvedata.com/terms) require the caller's own entitlement. No paid plan, account access, caching, redistribution or public display rights are assumed. The package returns the single requested observation for private use.
- The host injects credentials. FRED and Alpha Vantage require a query key on an outbound HTTPS request, so use only trusted transports without URL logging. Never pass credentials in CLI arguments, copy request URLs, expose raw provider errors, or attach raw responses to issues.

## Decisions checked on 2026-12-19

### Yahoo Finance (#16)

**No automated quotes.** The [Yahoo API terms](https://legal.yahoo.com/us/en/yahoo/terms/product-atos/apitnc/index.html) describe authorized credentials, account-specific access and restricted display under “Display of Content”. We could not establish a Finance quote endpoint or license available to this project for the following uses.

| Use | Decision |
| --- | --- |
| One person's research | Link to [the original IVV page](https://finance.yahoo.com/quote/IVV/). No automated reads, including anonymous access. |
| Open-source distribution | Ship neither a Yahoo client nor quote fixtures. The software license grants no data rights. |
| Hosted service | No delegated access, proxy, model transfer or redistribution. |
| Cache | No storage or reuse. No authorized retention interval established. |
| Display | No embedded quotes. No verified feed, delay, quota or permitted attribution terms for this application. |

Revisit only with a Yahoo agreement specifying the endpoint, permitted users, display and retention rights. For independently licensed local data, use the [local file contract](API.md). Filing revenue is available separately from SEC. For historical single-venue prices see Alpaca below.

### Alpaca Basic (#14)

Check [market data plans](https://docs.alpaca.markets/us/docs/about-market-data-api) and [historical bars](https://docs.alpaca.markets/us/reference/stockbarsingle-1). The published Basic equity plan covers US stocks and ETFs, lists history since 2016, a recent 15-minute restriction and 200 historical API calls per minute. The adapter deliberately selects IEX alone and excludes the current New York calendar day. Local eligibility, account terms and entitlements must be confirmed by the account holder. No signup, paid upgrade or broker operation is performed. A key pair can have wider authority than this reader. Use an isolated authorized host, remove the variables to disable it and revoke the pair at Alpaca if needed. No cache, public snapshots, sharing or hosted display.

### HiThink and Wind (#5–10)

Use the [vendor console](https://fuyao.aicubes.cn/admin/) to check personal access and revoke keys. Inject HITHINK_FINANCE_API_KEY only for an approved read. Remove it to disable calls. The transport allows only the NAV series, optional NAV snapshot, holdings, stock/bond dates and histories, and one ETF daily history path. There is no licensed cache to expire or reuse. Only an explicit per-second quota response can trigger the optional one-second retry. An unidentified 429 stops. Each HTTP attempt has an eight-second local wait deadline. At most two local reads may be active, including backoff. Cancellation or timeout releases the local slot, even when an adapter ignores the signal or a body stalls; late responses are discarded without another request. This does not establish that upstream processing stopped or its quota was restored.

The [daily contract](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/fund-market.md#market-historical) defines even adjust=null as **forward adjusted**. The [Wind reader](https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.zh-CN.md) requests unadjusted closes. Do not compute a three-session difference, infer a currency, or use a price tolerance to hide this mismatch. A comparable feed, confirmed identifiers, currency, quote precision and both entitlements are prerequisites for a real comparison. The separate local comparison tests exercise synthetic unadjusted prices only.

### US public sources (#13, #15)

- The SEC reader issues two identified requests with at least one second between starts per reader. Coordinate aggregate access across processes under [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). Supply only a contact approved for external transmission. On failed refresh no expired result is returned.
- The [DGS10 series page](https://fred.stlouisfed.org/series/DGS10) credits the Board of Governors of the Federal Reserve System (US) and specifies “Public Domain: Citation Requested”. Attribute the Board via FRED and retain the observation and vintage dates. See the [observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html). No storage, model transfer or automatic planning assumption is enabled. Historical yields and CPI do not set expected future returns or inflation.

## Local research input coverage

The [Wind fund contract](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/fund.md) describes product search, static fees and benchmark terms, NAV series and distribution records. A current fee does not establish its effective history. The [index contract](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md) separates index levels, related return indices and aggregated fundamentals. Basic information provides counts without constituent weights. The economic series contract alone does not identify a fund's FX fixing convention.

A contract review cannot certify account access, five years of matched PE methodology, a historical constituent file or a fund manager's conversion rule. The local research example makes no provider call. Supply only authorized, dated inputs, including the trading calendar and historical index files. No rights to cache, redistribute or send those inputs to a model are presumed.


### CSI 300: operator capability, not a live subscription

The [Wind index contract](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md), [indicator dictionary](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index-indicators.md) and [official transport](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/scripts/cli.mjs) document a separate `index_data/get_index_price_indicators` endpoint. `fund_data/get_fund_kline` access proves neither index entitlement nor model/display rights. This package performs no index request, reads no key and does not expose the projection over MCP; keep real observations within existing owner permissions. An operator can check one entitled call per environment and report only status, date and capability metadata, not raw quotes or credentials. If the response lacks identity, unit, date or time evidence, do not construct a confirmed projection.

The [CSI 300 methodology](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/indices/detail/files/zh_CN/000300_Index_Methodology_cn.pdf) covers a representative sample in Shanghai and Shenzhen. The documented Wind breadth fields concern the queried index, not all listed A shares. Turnover must not be returned without source currency, scale and coverage. The [SSE daily overview](https://www.sse.com.cn/market/stockdata/overview/day/) separately lists Shanghai main-board A, B and STAR turnover; this is end-of-day, one venue. [SSE data licensing](https://english.sse.com.cn/markets/dataservice/products/) distinguishes data access and distribution. No public hosted redistribution permission or reusable keyless daily all-market feed has been verified here.

### Major China index snapshots (contract only)

The same fixed [Wind index contract](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md) accepts index names or confirmed codes; the [field dictionary](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index-indicators.md) covers the date, time, session, level and percent-change fields already requested by the CSI 300 contract. The [SSE index directory](https://www.sse.com.cn/market/sseindex/indexlist/index.shtml) identifies its Composite as `000001`; the [CNI index directory](https://www.cnindex.com.cn/zh_indices/sese/scale/index.html?act_menu=0&index_type=100) identifies Shenzhen Component `399001` and ChiNext `399006`. We use their official Chinese names in request metadata and do not guess vendor-specific code suffixes; the exact returned identity and exchange must be established by the already authorized owner host.

This source/identity review and synthetic tests do not establish entitlements, vendor response shape or a public live feed for these indices. There is no new key, provider transport, MCP tool, model transfer, retention or redistribution right. Keep each index separate; the Composite is not all-A-share turnover, and the other two are constituent portfolios rather than the full market. Real all-venue turnover/breadth remains unverified. No automated public exchange read is added (the official exchange pages are navigation/reference material, not a proven stable API or permission grant). Verification of any live owner read remains outside this package and must use existing authorization.

### Index constituent breadth (contract only)

The same [fixed Wind indicator dictionary](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index-indicators.md#成分统计) documents three count fields for the queried index: advancing, declining and unchanged constituents. It also lists turnover, but this review does not establish monetary unit or whole-market coverage for that field, so no turnover projection is added. No combined all-A-share totals, actual owner entitlement, raw response shape or data distribution rights are established by this contract review.
