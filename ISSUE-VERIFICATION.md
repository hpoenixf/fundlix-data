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

## Real Codex host discovery checkpoint · 2026-12-30 ([#42](https://github.com/hpoenixf/fundlix-data/issues/42))

On Linux with Node 24.24.0 and Codex CLI 0.172.0-alpha.2, a clean, disposable `CODEX_HOME` registered `node /absolute/path/to/fundlix-data/src/mcp-cli.mts` from source commit `89be3175d275d90c76b63b2cc6de2d216f796b3b` with no public-source flags, account credentials or model turns.

- Codex `mcp list` reported the registration enabled. A separate, initialized Codex app-server `mcpServerStatus/list` returned Data server version `1.7.0`, no discovery error, and `list_data`, `describe_data` and `query_data`; all three advertised read-only, closed-world annotations. The query schema exposed the synthetic sample, explicit local observations and cutoff-bound offline SOFR replay. This was actual client discovery, not merely a configuration check.
- After `codex mcp remove fundlix-data` in that disposable home, `mcp list` showed no servers and a fresh app-server lookup returned an empty list. This verifies removal in a fresh client process, not revocation of an already-running session or previously obtained data.
- The existing `node --test test/mcp-server.test.mjs` suite passed 21/21 on the same source, including the CLI/stdio parity cases for the 510300 synthetic unit NAV, missing day and invalid calendar date. Those results are protocol-level evidence, not Codex model answers.

The official npm cold download did not complete, and an isolated app-server thread could not start because its local runtime required a user-owned mode-0700 socket directory. No direct client tool call or model answer was obtained; a second real AI client remains untested. #42 stays open until the package installation and both actual client query/answer and removal paths have their own evidence.

## Published package and supplemental Claude host checkpoint · 2026-12-30 ([#42](https://github.com/hpoenixf/fundlix-data/issues/42))

A separate macOS arm64 test used supported Node 25.9.0, a disposable consumer project, empty npm user/global configuration and an empty npm cache. The official registry download of `@fundlix/data@1.7.0` was 114,940 bytes, with 73 tarball entries and matching npm/locally computed integrity `sha512-v70x6fWGotEJuehJNsOAlquyJMNI+ptWzq/qexa4HExOYlZemTUShJVcvhMmtDWtGH2LnRFuaOKI+586XHB3WA==`. Offline installation from that tarball with scripts, audit and fund disabled installed one package.

- **Published package protocol check:** the installed stdio executable exposed the same three read-only, closed-world tools. Three synthetic queries passed: SSE 510300 unit NAV on 2028-02-29 = `1.2345` CNY per share (not the closing price); 2028-03-02 = missing/null; 2028-02-30 = `FUND_DATA_INVALID_CONTRACT`, `query.on/invalid-calendar-date`. This was a direct protocol check, not an AI client's interpretation.
- **Real supplemental host:** Claude Code 2.1.81 used a disposable HOME, CLAUDE_CONFIG_DIR, local registration and `--bare` mode; no account credentials, public-source flags or model turns were used. Its `mcp list` health check and `mcp get` both reported Connected. A transparent stdio observation recorded two real client `initialize` requests (proposed 2025-11-25) and Data's successful responses (version 1.7.0, protocol 2025-03-26). No `tools/list` or `tools/call` request was observed from Claude. After removing the local registration, a fresh `mcp list` reported no servers and no further handshake occurred. This confirms connection and fresh-client removal, not tool discovery, natural-language answers or active-session revocation.
- **OpenCode 2.0.6:** the isolated standalone MCP status request could not reach the Data server because the host lacked access to its project directory (EPERM); no handshake was observed. No permission change was attempted.

This is additional evidence, not a substitution for the Codex CLI plus OpenCode or Antigravity acceptance requested in #42. The issue remains open: the designated second host and actual tool invocations/natural-language answers in those two hosts are still unverified.
