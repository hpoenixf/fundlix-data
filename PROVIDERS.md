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
