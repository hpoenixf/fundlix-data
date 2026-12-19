# Read permissions and retention

This is the behavior of the library, not a grant of data rights. The library has no model transport, disk cache, shared credential store or redistribution endpoint. No raw API payload is included in the package. Consumers must obtain any further permission independently.

| Source | Purpose and access | Retention in this library | Downstream use |
| --- | --- | --- | --- |
| [HiThink](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/README.md) | Explicit personal entitlement for NAV or disclosed positions, fixed GETs only | No cache, no stale fallback | No model transfer, sharing or redistribution. Retention rights unknown. |
| [Wind](https://www.wind.com.cn/portal/zh/ClientApi/index.html) | Separate host client and user entitlement | No Wind access or cache in this package | Not enabled |
| [SEC](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) | Identified fair-access reads, Apple annual sales only | Reader-local memory, 15 minutes of freshness, discard the reader after use | Preserve original filing attribution, no redistribution enabled |
| [Bank of Canada](https://www.bankofcanada.ca/terms/) | Explicit daily indicative exchange rate | None | Credit source and explain modifications. Give prior notice of free availability for paid services. |
| [ECB](https://www.ecb.europa.eu/services/disclaimer/html/index.en.html) and [Bundesbank](https://www.bundesbank.de/en/statistics) | Same dated ECB fixing through two channels | None | Identify the ECB and distribution channel. No data archive bundled. |

Set keys in a local secret store only. Disable reads by removing credentials and revoke them at the vendor. Do not place keys in URLs, command arguments, tests, CI logs, assistants or guest sessions. The host must isolate accounts. No automatic provider switch or paid upgrade occurs.
