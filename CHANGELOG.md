# Changes

## 1.8.0

- **Local fund research:** Check exact interval endpoints without filling a missing date or computing returns; select a versioned annual fee declaration by share, fee type, effective date and disclosure cutoff; and read an explicitly supplied whole holdings disclosure without inventing coverage. These are independent SDK readers over supplied evidence. [#156](https://github.com/hpoenixf/fundlix-data/pull/156), [#157](https://github.com/hpoenixf/fundlix-data/pull/157), [#158](https://github.com/hpoenixf/fundlix-data/pull/158)
- **CLI and MCP:** Reuse the existing local input and `query_data` entries for the same two-column basis comparison (`--basis`, `operation: "compare-basis"`), with no new MCP tool or default network access. Caller-supplied CLI observations are no longer treated as authenticated provider responses; preserve long original document locators. [#159](https://github.com/hpoenixf/fundlix-data/pull/159), [#160](https://github.com/hpoenixf/fundlix-data/pull/160), [#161](https://github.com/hpoenixf/fundlix-data/pull/161)
- **Index evidence:** Add owner-only, offline contracts for major China index snapshots and separately supplied constituent breadth, not a new live connector or verified market-wide coverage. [#136](https://github.com/hpoenixf/fundlix-data/pull/136), [#137](https://github.com/hpoenixf/fundlix-data/pull/137)
- **Data quality and cancellation:** Keep unspecified adjustment/income methods unverified, distinguish a missing provider NAV from an absent day, clarify FX fixing evidence, reject zero raw prices, bound local transport waits, and stop MCP dispatch when output closes. No automatic retries, provider fallback or new entitlements. [#138](https://github.com/hpoenixf/fundlix-data/pull/138), [#139](https://github.com/hpoenixf/fundlix-data/pull/139), [#141](https://github.com/hpoenixf/fundlix-data/pull/141), [#142](https://github.com/hpoenixf/fundlix-data/pull/142), [#143](https://github.com/hpoenixf/fundlix-data/pull/143), [#145](https://github.com/hpoenixf/fundlix-data/pull/145), [#147](https://github.com/hpoenixf/fundlix-data/pull/147), [#148](https://github.com/hpoenixf/fundlix-data/pull/148)
- **Consumer evidence:** Extend installed MCP date regressions and retain the dated, version-specific real host discovery/handshake checkpoints in [ISSUE-VERIFICATION.md](ISSUE-VERIFICATION.md). They do not establish two-client natural-language answers, active-session revocation or live vendor access. [#162](https://github.com/hpoenixf/fundlix-data/pull/162), [#164](https://github.com/hpoenixf/fundlix-data/pull/164), [#165](https://github.com/hpoenixf/fundlix-data/pull/165)

中文：离线核对基金起止端点、费率公告与整份持仓披露，保留来源、日期和修订，不填缺日、不计算收益；CLI、MCP 与 SDK 复用同一口径检查，外部 JSON 不冒充已认证的供应商响应。指数快照和成分涨跌家数仍仅是本地证据契约，不新增实时连接或权限。两客户端真实问答验收与真实供应商对账仍独立进行（#42/#43），历史 1.7.0 安装和客户端记录保持原样。

## 1.7.0

- **Fund measurement basis:** Add the offline `compareFundColumnBasis` SDK helper over existing fund observation, disclosed fund record and benchmark types. Explain mismatched shares, metrics, dates, units, currencies and income/adjustment methods without calculating returns or replacing values. Unknown adjustment methods and post-cutoff revisions remain unavailable or unverified. The shipped synthetic `examples/research.mjs --columns` shows why adding cash distributions to an already income-included series can double-count them. [#133](https://github.com/hpoenixf/fundlix-data/pull/133)
- **MCP discovery:** Use the same versioned meaning and caution definitions in fund descriptors; distinguish supported query metrics from metrics represented in the bundled sample. The command help and initialization show whether live SOFR/CPI-U are enabled and how to start an explicitly opted-in session. No new MCP tools, live data sources, provider entitlements or network access by default. [#132](https://github.com/hpoenixf/fundlix-data/pull/132), [#134](https://github.com/hpoenixf/fundlix-data/pull/134)

中文：同一只基金的两列数据是否可比，不再只看数值。份额、指标、日期、币种、单位、复权和含息方式均有明确依据；晚披露的修订不补进旧截止日，未知不猜。原 CLI 读取及数值双源比较不变。现有三个 MCP 工具共享口径定义并区分样例覆盖；仍无需模型或数据 Key 做离线检验。真实供应商权限与双 AI 客户端原回答验收仍独立进行（#42/#43），不计为本版已验证。

## 1.6.4

- **Fund NAV and prices:** When checking a HiThink NAV snapshot, require the same fund and Shanghai valuation date as the monthly row. An absent date cannot corroborate or contradict the monthly NAV. The exact-date CLI now explains that a missing row in the provider's monthly window is not proof the fund never published a NAV. Wind and US historical-close readers no longer treat an unconfirmed current-day bar as a final close; the US check runs before any provider request. [#107](https://github.com/hpoenixf/fundlix-data/pull/107), [#124](https://github.com/hpoenixf/fundlix-data/pull/124), [#125](https://github.com/hpoenixf/fundlix-data/pull/125), [#126](https://github.com/hpoenixf/fundlix-data/pull/126)
- **What a fund number means:** Reject conflicting disclosed currencies for a benchmark or mixed-currency unit NAV series, and reject non-null raw market prices for explicitly unlisted OTC shares. For fund conversion, an explicitly different contract rate label withholds the conversion row without discarding the original quote or guessing equivalence. [#109](https://github.com/hpoenixf/fundlix-data/pull/109), [#114](https://github.com/hpoenixf/fundlix-data/pull/114), [#116](https://github.com/hpoenixf/fundlix-data/pull/116), [#122](https://github.com/hpoenixf/fundlix-data/pull/122)
- **Historical public data:** Ask BLS for the requested CPI-U year rather than searching a rolling three-year window; a missing month remains missing. Reject purported SOFR vintages before the official series began and partial-year disclosures offered as completed annual statistics. [#105](https://github.com/hpoenixf/fundlix-data/pull/105), [#110](https://github.com/hpoenixf/fundlix-data/pull/110), [#115](https://github.com/hpoenixf/fundlix-data/pull/115)
- **MCP:** Replay caller-supplied historical SOFR records with an explicit cutoff on the default offline server. Live SOFR and CPI-U still require their own opt-in. Discovery now gives dated public examples and identifies which fund metrics accept a range; cancellation stops the affected in-flight public read. Both entrypoints remain read-only. USD/CAD remains a CLI/SDK reader, not a new MCP dataset. [#111](https://github.com/hpoenixf/fundlix-data/pull/111), [#117](https://github.com/hpoenixf/fundlix-data/pull/117), [#118](https://github.com/hpoenixf/fundlix-data/pull/118), [#119](https://github.com/hpoenixf/fundlix-data/pull/119), [#123](https://github.com/hpoenixf/fundlix-data/pull/123)

中文：查旧基金净值时，要区分“这次月窗口没有返回”与“基金从未披露”，也不能用另一天的快照证明这一天的净值。已知报价币种或基金折算口径冲突时，不再拿貌似相近的数字顶替。没有新增行情权限；两家真实供应商的同日核对与两个 AI 客户端的真实回答仍待独立验证。

## 1.6.3

- **HiThink ETF closes:** A numeric daily bar for the Shanghai date on which the request began is withheld until a later date, because the provider gives no per-row finalization time. A request crossing midnight does not retroactively finalize the bar. An older returned value is not historical as-of evidence; forward-adjusted closes remain incomparable with unadjusted Wind closes.
- **Wind CSI 300:** An owner-only, offline snapshot contract validates reported index identity, point units, observation time and retrieval cutoff. No new vendor entitlement, live connector, broad A-share market coverage or market-wide turnover/breadth is demonstrated. The route is contract-only.
- **中文：** 同花顺当日 ETF 日线没有逐条最终发布时间，宁可返回未知，也不把盘前或盘后未确认数值当作最终收盘。跨午夜请求按发起日判断。新增沪深300指数本地证据契约，不代表已开通 Wind 指数行情权限或完成两家供应商真实对账。

## 1.6.2

- **MCP:** Each bundled synthetic series now includes a dated `exampleQuery` you can pass straight to `query_data`. It preserves market, metric and disclosure cutoff where known. The undated `query` template is unchanged. [#99](https://github.com/hpoenixf/fundlix-data/pull/99)
- **Alpaca IEX:** A missing or unusable local key pair reports `credentials-required` without sending a request; an HTTP 401/403 reports `provider-forbidden`. The CLI gives a next step and a clearly labelled offline example. It neither substitutes a synthetic price nor changes entitlements. [#98](https://github.com/hpoenixf/fundlix-data/pull/98)

中文：MCP 的内置合成样例现在自带能直接查询的日期，不用猜哪天有净值，也不会把收盘价当作净值。Alpaca 查询失败时可以分清是本地没有可用凭据，还是供应商拒绝了请求；离线示例不会替代真实行情。本版不代表已经验收真实 AI 客户端回答或获准访问 Alpaca 行情。

## 1.6.1

- Fix a gap in the offline source guide: `fundlix-data route alpaca-iex-close` now points to the existing Alpaca historical IEX reader in English or Chinese. Discovery requires no keys and sends no request. Reading a price still requires an authorized Alpaca key pair; an IEX bar is not a consolidated US close. No provider, data entitlement or live-market verification was added ([#95](https://github.com/hpoenixf/fundlix-data/pull/95)).

## 1.6.0

- Opt MCP clients into the public, no-key BLS monthly CPI-U index with `--public-cpi-u`. It is independent of `--public-sofr`; neither data source is enabled by default. CPI-U returns an unadjusted index level, not an inflation rate or a historical vintage ([#91](https://github.com/hpoenixf/fundlix-data/pull/91)).
- Bind MCP history cursors to the original query and observation set. Page size can change; restart from page one when upgrading with an old cursor or when the results change ([#90](https://github.com/hpoenixf/fundlix-data/pull/90)).
- Distinguish malformed host-provided Wind rows from a valid empty result, and reject later-day historical SOFR recalculations claimed as same-day published revisions ([#92](https://github.com/hpoenixf/fundlix-data/pull/92), [#93](https://github.com/hpoenixf/fundlix-data/pull/93)). These are contract checks on supplied records, not new live vendor coverage.

## 1.5.1

- Reject partial or redirected reference-data responses and cancel late HiThink response bodies before reading them. The central-bank FX channel check cannot report agreement from an incomplete response. ([#82](https://github.com/hpoenixf/fundlix-data/pull/82), [#83](https://github.com/hpoenixf/fundlix-data/pull/83), [#84](https://github.com/hpoenixf/fundlix-data/pull/84))
- Reject malformed CPI-U month identities and contradictory FRED units, vintage or observation bounds instead of reporting a value or a verified gap. ([#85](https://github.com/hpoenixf/fundlix-data/pull/85), [#86](https://github.com/hpoenixf/fundlix-data/pull/86))
- Reject impossible SOFR publication claims before the next New York calendar day, and date-only disclosures whose claimed retrieval precedes the earliest possible civil day. ([#87](https://github.com/hpoenixf/fundlix-data/pull/87), [#88](https://github.com/hpoenixf/fundlix-data/pull/88))
- Regression coverage is offline and uses synthetic responses or records. No new live vendor coverage or independent Codex, AGY or OpenCode acceptance is claimed; #43 remains open.

## 1.5.0

- Extend the offline source catalog with CPI-U, the EUR/USD channel check, the FRED Treasury-yield vintage and SEC annual-revenue routes. Discovery reads neither keys nor contact variables and makes no provider requests. The underlying data readers and entitlement requirements remain unchanged.
- Advertise read-only and external-reach MCP tool hints for the 2025-03-26 protocol; keep the 2024-11-05 descriptor shape. External access is still opt-in for public SOFR only. Reject explicitly supplied non-object tool arguments, while allowing omitted arguments. Hints do not change authorization.
- Reject observations that arrive after cancellation or a transport deadline; reject incomplete SEC response documents and prevent timed-out SEC body reads from populating the cache. Keep original source states, exact dates and existing error codes. ([#65](https://github.com/hpoenixf/fundlix-data/pull/65), [#66](https://github.com/hpoenixf/fundlix-data/pull/66), [#67](https://github.com/hpoenixf/fundlix-data/pull/67), [#76](https://github.com/hpoenixf/fundlix-data/pull/76))
- Reject inconsistent explicit publication versus retrieval timestamps and preserve ambiguity between conflicting co-latest fund profiles, even when their names differ. ([#68](https://github.com/hpoenixf/fundlix-data/pull/68), [#70](https://github.com/hpoenixf/fundlix-data/pull/70))
- Improve bilingual, project-local CLI/MCP onboarding. Add framed, exact-ID MCP regression coverage and cold-installed consumer checks. The repository also includes a standalone synthetic revision-replay example and a newcomer contribution workflow; these repository-only materials are not added to the npm tarball.
- Evidence: the package pipeline verifies offline fixtures and an installed tarball on the supported Node 22, 24, 25 and 26 lanes. New regression cases do not establish live vendor coverage, independent source agreement, or external adoption. Actual Codex, AGY and OpenCode client acceptance evidence is still pending (#43); same-day Wind/HiThink reconciliation and account-specific entitlements remain unverified.

## 1.4.1

- Reject zero closing prices in ETF close comparisons. Valid zero observations for other metrics are unchanged ([#47](https://github.com/hpoenixf/fundlix-data/pull/47)).
- Return `FUND_DATA_INVALID_CONTRACT` with the affected field for invalid exchange-calendar and NAV disclosure timestamps, without echoing the input. Preserve the existing release-time cutoffs and keep unknown NAV publication times unset ([#49](https://github.com/hpoenixf/fundlix-data/pull/49)).
- These fixes are verified with offline fixtures. No new live vendor coverage or same-day Wind and HiThink reconciliation is claimed.

## 1.4.0

- Select dated fund profiles, original NAV and event records, benchmark levels, raw FX quotes, monthly CSI 300 PE and historical constituent files.
- Map host-provided Wind closes and read versioned exchange calendars and publication records.
- Query China CPI, household spending and wage tables by source dimensions. Include an offline SDK example verified from the installed package.
- Select SOFR using the publication information known by a cutoff; discover data sources and access requirements offline.
- Accept standard MCP request metadata without relaxing tool arguments. Extend offline Alpaca IEX checks; no new live provider coverage is claimed.

## 1.3.0

- Accept Node 25.9.0 within major 25 and test it alongside the existing Node 22, 24 and 26 lanes.

- Read raw historical IEX bars with explicit Alpaca credentials and keep forward-adjusted HiThink prices separate from unadjusted closes.
- Restrict HiThink paths, check returned identifiers, stop on unknown quotas and offer an optional NAV snapshot check in the CLI.
- Verify SEC annual filing selection, CLI and MCP parity, and report-period boundaries offline.

## 1.2.0

- Add an optional zero-runtime-dependency stdio MCP server with paged discovery, dataset descriptions, an offline synthetic sample and queries over caller-supplied local observations.
- Preserve observation provenance, exact dates, disclosure cutoffs, missing days and metric identity in MCP results.
- Expose the public New York Fed SOFR reader only when the server starts with the explicit `--public-sofr` flag.

## 1.1.0

- Include [English](CONNECT.md) and [Chinese](CONNECT.zh-CN.md) setup guides, provider links and ready-to-copy prompts.
- Read dated DGS10 observations with an optional vintage, SOFR by effective date and monthly CPI-U.
- Read US unadjusted daily closes from Alpha Vantage or Twelve Data. Compare the exact session with an optional absolute USD tolerance.
- Keep the offline default, existing 1.x schemas and zero runtime dependencies.

## 1.0.0

- Stabilize the root ESM and TypeScript contract and expose typed `FundDataError.code` values. Existing error messages and observation schemas are preserved.
- Read a calendar range with `selectFundHistory` or `--from`. Preserve gaps, disclosure cutoffs and the last usable observation separately. Reject ambiguous and mixed-source histories.
- Verify the public types, CLI history, zero dependency tree and error handling from an isolated installation. See [API.md](API.md) for the 1.x compatibility policy.

## 0.2.0

- Supply a local JSON array or cancellable callback for an exact fund query. No automatic source fallback.
- Compare dated NAVs or exchange closes with decimal tolerance and explicit missing, disputed or unverified outcomes.
- Export a synthetic example with `--example` and query authorized disclosed holdings with the existing HiThink reader.

## 0.1.0 · staged candidate

- Extracted the MIT package from [Fundlix 61d1ae56](https://github.com/hpoenixf/fundlix/commit/61d1ae56f0556d7f4be14ef000f71ec362a129b9).
- Added a Bank of Canada official daily observation and a two-channel check of the ECB reference rate.
- Added clean consumer verification of the tarball, executable, declarations and failure paths.
- Added monthly OTC NAV, explicit snapshot comparison and bounded cancellable quota backoff.
