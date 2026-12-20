# Fundlix Data issue verification · 2026-12-19

Base [b837a95](https://github.com/hpoenixf/fundlix-data/commit/b837a95). These checks describe the 1.3.0 changes. No production credentials, licensed quotes or contact details are required for reproduction.

| Issue | Reproducible evidence | Remaining verification |
| --- | --- | --- |
| [#5](https://github.com/hpoenixf/fundlix-data/issues/5) | [Transport](src/hithink-http.mts) restricts paths and checks HTTP, business code and envelope identity. [Tests](test/contract.test.mjs) cover missing credentials and denial. | Personal entitlement and real response under #7. |
| [#6](https://github.com/hpoenixf/fundlix-data/issues/6) | [Quota and isolation tests](test/nav-month.test.mjs), [SEC expiration](test/sec-edgar.test.mjs), [permissions](PROVIDERS.md). | HiThink cache remains disabled. |
| [#7](https://github.com/hpoenixf/fundlix-data/issues/7) | [Manager chart and report reconciliation](RELEASE.md#manager-disclosure-check-on-2026-12-19), dated monthly sequence, optional CLI snapshot check, [research instructions](skills/fund-nav-research/SKILL.md). | Authorized manager comparison and separate model-answer evidence unavailable. |
| [#8](https://github.com/hpoenixf/fundlix-data/issues/8) | [Manager samples](README.zh-CN.md#来源核对记录) and synthetic feeder, share and holiday tests. | Vendor suffix and coverage unverified for each sample. |
| [#9](https://github.com/hpoenixf/fundlix-data/issues/9) | [Two-period stock, bond and disclosure checks](test/holdings.test.mjs) and historical manager calculations. | Vendor weights and historical denominator unconfirmed. |
| [#10](https://github.com/hpoenixf/fundlix-data/issues/10) | [Adjusted bars](test/hithink-market.test.mjs) and [local comparisons](test/fund-source.test.mjs). | Adjustment mismatch prevents a three-day unadjusted comparison. No Wind call. |
| [#12](https://github.com/hpoenixf/fundlix-data/issues/12) | [Same-fixture CLI and MCP test](test/mcp-server.test.mjs), [setup and removal](MCP.md). | Independent external user walkthrough pending. |
| [#13](https://github.com/hpoenixf/fundlix-data/issues/13) | [Synthetic annual filings](test/sec-edgar.test.mjs), including amendments and refresh failures. | Identified SEC read and original filing reconciliation pending. |
| [#14](https://github.com/hpoenixf/fundlix-data/issues/14) | [IEX tests](test/alpaca.test.mjs) cover raw IEX bars, DST, basis and currency, partial credentials, and ambiguous or missing sessions. | One permitted live bar pending. |
| [#15](https://github.com/hpoenixf/fundlix-data/issues/15) | [DGS10 rights](PROVIDERS.md) and [vintage, stale date and gap tests](test/us-data.test.mjs). | Authorized FRED read pending. |
| [#16](https://github.com/hpoenixf/fundlix-data/issues/16) | [Yahoo terms review and manual link](PROVIDERS.md). | No automated integration under the reviewed terms. |

Run `npm ci --ignore-scripts`, `npm test` and `npm run verify:package` using a supported Node version. For the historical Fundlix CLI compatibility suite, run `node scripts/verify-package.mjs --host /path/to/fundlix` after building. The host checkout must contain commit 61d1ae56. All provider responses in these suites are synthetic.
