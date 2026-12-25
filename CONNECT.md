# Connect a data source and find its API key

[中文指南](CONNECT.zh-CN.md) · [Package overview](README.md) · [API reference](API.md)

Start with the question. SOFR, CPI-U and exchange rates work without an account. A single US closing price needs one market data provider. Comparing two quotes requires both providers.

## Start with “Is this a fund NAV or a closing price?”

This first example uses fictional records in the package. No data key, model account or market data API is needed for the [terminal walkthrough](#1-try-one-local-observation). Or copy this into Codex or Claude Code:

```text
Use the bundled offline example in @fundlix/data 1.7.0. What was the example unit NAV on 2028-02-29, and why can't the closing price in the same fixture substitute for it?
Install the pinned package in a fresh directory, then run ./node_modules/.bin/fundlix-data. Read only its local fixture. Do not contact data vendors or ask me to configure a key.
Report the value, metric, date and source type. Say explicitly that it is a synthetic example, not actual fund data.
```

### Copy this prompt when you want to query real data

Replace the first line with your question. Keep secrets out of the conversation.

```text
Check the US ten-year Treasury yield for 2025-01-02 using the data vintage available on 2025-01-06.

Help me run this one read-only task with @fundlix/data 1.7.0.
Check Node and the installed version. If absent, install that exact version in a fresh temporary directory.
Run the offline sample and --help. Read CONNECT.md in the installed package.
Identify the source, required rights and any keyless option. Check only whether the required variables are set.
If missing, give me the official link, the menu path and the variable name.
Let me sign in, accept terms and configure my own secret store or private terminal.
Never ask for a key in chat or display secrets, environment dumps, request URLs, headers or raw payloads.
Do not enroll in paid plans, enable trading, or forward licensed data to a model or third party.
If you cannot inherit my environment, give me the exact command to run in the same terminal.
Once authorized, run only the requested check once. Distinguish installation, credential presence,
live access and whether the observation answers the question. Report permitted status, source,
observation date, vintage, units and retrieval time. Never fill gaps with zero or another date.
```

For two sources, replace the first line with this request.

```text
Check SPY's unadjusted USD closing price for the most recent completed New York trading day.
Confirm the date first. Use Alpha Vantage and Twelve Data once each, with zero tolerance.
Preserve the exact difference. If either side is missing, report incomplete.
```

## 1. Try one local observation

Use Node.js 24.24.0 in an empty directory. Skip initialization in an existing project.

```sh
node --version
npm init -y
npm install --save-exact --ignore-scripts @fundlix/data@1.7.0
./node_modules/.bin/fundlix-data
```

Look for unit NAV `1.2345` on 2028-02-29 and `observation.source.reference: synthetic:unit-nav`. Only installation contacts npm. The sample reads bundled data and does not prove vendor access or live market-data authorization.

To explain two existing fund data columns before calculating a return, run `node node_modules/@fundlix/data/examples/research.mjs --columns` with 1.7.0. The fully synthetic output includes incompatible A/C shares, price versus NAV, later corrections withheld at a cutoff and a warning against adding a distribution to an income-included series. No model, key or vendor call is needed. See the [basis-check API](API.md#check-whether-two-fund-data-columns-can-be-compared).

**Want one real public observation next?** `./node_modules/.bin/fundlix-data sofr --on 2025-01-02` contacts the New York Fed, without a key. Check `available`, series `SOFR`, and the requested effective date in `observedOn`. For the US CPI-U index for January 2025, try `cpi-u --month 2025-01`. For a historical reference rate, try `boc-usd-cad --on 2025-01-02`. Skip this optional step if you only want to verify installation.

## 2. Find the right credential

| Task | Official sign-in and navigation | Host variable |
|---|---|---|
| US ten-year yield | [FRED API Keys](https://fredaccount.stlouisfed.org/apikeys) → sign in, optionally with Google → check the application descriptions. Select **Request API Key** for a new application, describe the use accurately and review the [terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html). Find your application in the list. Use a distinct key per application. | `FRED_API_KEY` |
| Recent US daily prices | [Alpha Vantage free key](https://www.alphavantage.co/support/#api-key) → choose your actual role, enter your project or organization and email → **Get Free API Key**. Save the key from the confirmation before closing the page. Contact support to recover an existing key. | `ALPHA_VANTAGE_API_KEY` |
| A specific US close | [Register with Twelve Data](https://twelvedata.com/register), optionally with Google → [API keys](https://twelvedata.com/account/api-keys) → **Secret key** → **Reveal**. Store it securely, then select **Hide key**. Check plan coverage and credits. | `TWELVE_DATA_API_KEY` |
| Chinese OTC fund NAV or disclosed holdings | [HiThink](https://fuyao.aicubes.cn/admin/) → sign in with your HiThink account. For QR login use the 同花顺 app. Check 已创建 API Key first. If necessary choose 创建 API Key, give it a name such as fundlix-personal and issue the key. Do not substitute a Wencai credential. | `HITHINK_FINANCE_API_KEY` |
| Wind listed fund close | [Wind AI Financial Market](https://aifinmarket.wind.com.cn/#/user/overview) → sign in → return to the account overview for the API key. Check fund MCP access. Use the [separate Fundlix host command](https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.md). The standalone CLI has no Wind command. | `WIND_API_KEY` in the host only |

Example FRED description, if accurate for your use.

> Personal research with Fundlix. I will check historical US Treasury yields, retain observation dates and cite the source. No public redistribution.

[SEC EDGAR](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) requires a contact instead of a key. Set `FUNDLIX_SEC_USER_AGENT` to your application name, a space and your approved contact email. The SEC receives that information. Run `npx fundlix-data sec-edgar --issuer AAPL --period-end 2025-09-27`.

## 3. Run from the terminal that holds the key

In macOS or Linux Bash or Zsh, run the following lines one at a time. When read waits for input, paste the key and press Enter. Input is hidden. Keep the key out of commands and history.

```sh
set +x
printf 'FRED API Key > '
IFS= read -rs FRED_API_KEY
printf '\n'
export FRED_API_KEY
```

```sh
node -e "console.log(process.env.FRED_API_KEY?.trim() ? 'configured' : 'missing')"
./node_modules/.bin/fundlix-data fred-dgs10 --live 2025-01-02 --vintage 2025-01-06
unset FRED_API_KEY
```

For another source substitute its variable and command. Set both market variables in the same terminal before comparing. The CLI reads process variables and does not auto-load .env. An existing editor, agent or remote process cannot inherit a later export from another shell.

For a server, keep separate secrets in OpenBao or your existing manager. Give the runtime read access to the required paths only. Inject the corresponding variables into the child process on the execution host. The CLI does not log in to OpenBao. Never pass an administrator token to the package. Disable URL logging for FRED and Alpha Vantage, which use query credentials. Twelve Data uses an authorization header. Revoke and replace exposed keys at the issuer.

## 4. Verify one query

Replace the example date with a completed session within the most recent 100 trading days. Choose one command. The comparison already calls both sources.

```sh
./node_modules/.bin/fundlix-data us-close --live alphavantage SPY 2026-12-15
./node_modules/.bin/fundlix-data us-close --live twelvedata SPY 2026-12-15
./node_modules/.bin/fundlix-data compare-us-closes --live SPY 2026-12-15
```

For HiThink use `./node_modules/.bin/fundlix-data hithink-month --live VERIFIED_THSCODE A CNY`. Verify the full identifier including suffix, share class and currency with the manager first. An exchange close cannot substitute for unit NAV.

| Result | What to check |
|---|---|
| `available` | Check the symbol, date, unit and source. FRED vintage is the version date. SOFR uses the effective day. CPI-U is an index. |
| `forbidden` | Verify the variable in the executing shell, then your account and endpoint permissions. A missing key can produce this result. |
| `missing` or `incomplete` | Check trading dates, coverage window and each side. Both keys must exist before a comparison starts. |
| `conflict` | Check the price basis, precision and difference. Apply an absolute USD tolerance only if agreed in advance. |
| `rate-limited` or `daily-limited` | Wait for quota recovery. Avoid repeated calls. |
| `timeout`, `unavailable` or `invalid-response` | Check network access from the execution host and provider status. Share sanitized status codes only. |

[Public API](API.md) · [Data rights and retention](PROVIDERS.md)

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

### 1.3.0 · Alpaca Basic history

Check [plan coverage](https://docs.alpaca.markets/us/docs/about-market-data-api) and eligibility in your region. Have the authorized host inject APCA_API_KEY_ID and APCA_API_SECRET_KEY. With the pinned package above, run `./node_modules/.bin/fundlix-data us-close --live alpaca IVV 2025-06-12`. This is an unadjusted USD IEX bar. Its timestamp marks the start of the New York trading date. Never mix it with split- or dividend-adjusted data. In 1.6.2, `forbidden` distinguishes `credentials-required` (no request sent) from `provider-forbidden` (HTTP 401/403). A 429 remains `rate-limited`; today's or a future New York date is `historical-only`. The CLI's `offlineExample` points to synthetic fund observations, not a fallback quote. Remove both variables to disable access. For an offline synthetic fund example run `./node_modules/.bin/fundlix-data`. See [access decisions including Yahoo Finance](PROVIDERS.md).

## Find an entry offline

From the project where you installed the pinned package in step 1, run `./node_modules/.bin/fundlix-data route` for the supported spellings and `./node_modules/.bin/fundlix-data route "Wind unadjusted close"` for one match. The lookup reads no keys and sends no requests. Unknown questions return `unsupported` (exit 1). The default synthetic demo is not market data. An exchange close cannot replace unit NAV.

**Whole-market A-share turnover or breadth.** On a build with this guide, `./node_modules/.bin/fundlix-data route "A-share market breadth"` (or `"A-share market turnover"`) still exits 1: no verified cross-venue observation is available. The optional `guidance.venuePages` links to Shanghai, Shenzhen and Beijing for manual inspection; it does not fetch or license any quote. Match the trading date, intraday/close cutoff, A-share universe and units. For example, the [Shenzhen December 2025 report](https://docs.static.szse.cn/www/market/periodical/month/W020260107516671606751.html) labels stock turnover separately from total turnover in CNY, not as A-share-only turnover. An index move is not a count of advancing and declining stocks.

| Ask with `./node_modules/.bin/fundlix-data route` | Entry | Official guide | Host variable |
| --- | --- | --- | --- |
| CSI 300 index snapshot capability | owner-contract-only | https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md | — |
| Major China index snapshot capabilities | owner-contract-only | https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md | — |
| Index constituent breadth capability | owner-contract-only | https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index-indicators.md | — |
| SOFR | standalone | https://www.newyorkfed.org/markets/reference-rates/sofr | — |
| US CPI-U index | standalone | https://data.bls.gov/timeseries/CUUR0000SA0 | — |
| ECB USD per EUR reference rate | standalone | https://data.ecb.europa.eu/ | — |
| US ten-year Treasury yield vintage | standalone | https://fredaccount.stlouisfed.org/apikeys | FRED_API_KEY |
| Apple annual revenue SEC filing | standalone | https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data | FUNDLIX_SEC_USER_AGENT |
| HiThink OTC fund unit NAV | standalone | https://fuyao.aicubes.cn/admin/ | HITHINK_FINANCE_API_KEY |
| Wind unadjusted close | fundlix-host | https://aifinmarket.wind.com.cn/#/user/overview | WIND_API_KEY |
| Bank of Canada USD/CAD | standalone | https://www.bankofcanada.ca/rates/exchange/daily-exchange-rates/ | — |
| Alpaca IEX historical close | standalone | https://docs.alpaca.markets/us/docs/about-market-data-api | APCA_API_KEY_ID, APCA_API_SECRET_KEY |

With 1.6.1, `./node_modules/.bin/fundlix-data route alpaca-iex-close` explains how to find the unadjusted USD close on IEX. This is one venue, not a consolidated US price. Discovery needs no credentials; only the separate historical query uses an existing authorized key pair. With npm 1.6.0, use the [historical command above](#130--alpaca-basic-history) directly; that version does not include this route.

Since 1.6.0, try `./node_modules/.bin/fundlix-data route sofr`, `./node_modules/.bin/fundlix-data route cpi-u`, `./node_modules/.bin/fundlix-data route check-eur-usd`, `./node_modules/.bin/fundlix-data route fred-dgs10` or `./node_modules/.bin/fundlix-data route sec-edgar` offline. The older 1.4.1 route catalog returned `unsupported` for the new entries; their direct query commands were already available (see `--help`). For a standalone route, `next` is a command template. Replace its leading executable name with `./node_modules/.bin/fundlix-data` so you use the installed version, without a global install or discovery download. Only the separate data query needs internet access; the Wind host link is reading material, not a standalone command. CPI-U is the monthly, unadjusted US index (1982–84 = 100), not an inflation percentage. Version 1.6.4 requests the specified year from BLS and does not substitute an adjacent month. If you are still on 1.6.3, it only searches a rolling three-year window: an older `missing` result does not establish that BLS never published the month. The exchange rate is USD per euro. The ECB and Bundesbank distribute the **same fixing**: agreement is a channel check, not two independent prices.

Only run a returned command after reviewing its source, entitlements and date. The FRED example requests the vintage available on a specified date and needs the existing API key. The SEC route has no account or API key requirement, but needs the approved contact sent via the User-Agent; its exact supported issuer is AAPL. Neither route reads the variable nor contacts the provider during discovery. For the HiThink example set THSCODE in your shell to an independently verified OTC A-share-class identifier with suffix, in CNY. The supplied command uses September 30, 2026. Wind links to the Fundlix host. The standalone package does not run Wind.
