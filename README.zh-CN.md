# Fundlix Data · 独立数据包

[English](README.md) · [开发者文档](https://fundlix.net/zh-CN/developers/data/) · [接入数据源](CONNECT.zh-CN.md) · [MCP 指南](MCP.md) · [变更记录](CHANGELOG.md) · [参与贡献](https://github.com/hpoenixf/fundlix-data/blob/main/CONTRIBUTING.md)

**同一只 ETF，交易所的收盘价和基金公司公布的单位净值，为什么对不上？**

先看你查的是哪个指标。Fundlix Data 会把数值、日期、单位和来源一起列出来，方便你逐项核对。

用受支持的 Node.js 和 npm 在空目录运行已发布的 1.8.0 示例。首次下载需要联网，示例可以离线运行，无需密钥、模型或数据库。试用未发布的源码时，请先在本地构建并安装 tarball。

```sh
npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data
```

实际 JSON 节选：

```text
"metric": "unit-nav",
"currency": "CNY",
"unit": "currency-per-share",
"value": "1.2345",
"observedOn": "2028-02-29",
"provider": "fixture",
"reference": "synthetic:unit-nav"
```

这里的 `unit-nav` 指单位净值。`1.2345` 是示例为 2028 年 2 月 29 日设定的虚构数值，不能当作当天的收盘价或实盘行情。

![合成样例 SSE 510300：2028-02-29 单位净值 1.2345 元每份，来源 synthetic:unit-nav；收盘价 1.3200 元每份，来源 synthetic:daily-close。2028-02-28 单位净值缺失，observation 为 null，不是零。](assets/data-provenance.zh-CN.svg)

默认查询只读取单位净值。随附合成样例中另一条记录才是收盘价（`close`），两者指标不同。若指定日期没有对应记录，返回 `missing`，且 `observation: null`，并非实测数值为零。

<details>
<summary>查看合成样例并复算缺失日期</summary>

```sh
npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data --example > sample.json
npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data --input sample.json --from 2028-02-28
```

第一条命令保存同一份合成资料（含收盘价记录）；第二条命令返回 2 月 28 日净值缺失、2 月 29 日净值可用。演示不会访问行情供应商。正式使用时，参阅[数据源与授权指南](PROVIDERS.md)，区分官方公开数据和需要得到授权的供应商数据。

</details>

<details>
<summary>版本、兼容范围与项目内安装</summary>

1.8.0 支持 Node 22.23.2–22.x、24.12.0–24.x、25.9.0–25.x 和 26.15.1–26.x。无需 Fundlix Runtime、界面或账户。

1.8.0 新增离线[区间端点口径核对](API.md#check-two-exact-fund-interval-endpoints)、[年度费率公告](API.md#read-an-explicitly-supplied-fund-fee-announcement)与[整份持仓披露](API.md#read-a-supplied-fund-holdings-disclosure-without-inventing-coverage)读取。现有 CLI 和 MCP 本地数据集均可执行[基金数据口径核对](API.md#use-the-same-basis-check-through-the-local-cli-or-mcp)。只检查已提供的证据，不增加实盘行情权限，也不计算投资收益。详见[变更记录](CHANGELOG.md#180)。

1.7.0 新增离线[基金数据口径核对](API.md#check-whether-two-fund-data-columns-can-be-compared)，MCP 数据发现也复用同一份指标解释。明确净值、价格、现金分红和基准能否直接比较，不把累计净值当成分红再投资收益、不猜复权方式，也不重复计入分红。MCP 帮助和会话说明清楚区分实际启用的公开数据读取与默认离线模式。详见[变更记录](CHANGELOG.md#170)。

1.6.4 查基金净值时会提示供应商月窗口的限制，核对快照时也会检查估值日。历史 SOFR 记录可以直接在 MCP 中离线回放。完整说明见[变更记录](CHANGELOG.md#164)。

1.6.2 的 [MCP 样例目录](MCP.md)会直接给出可离线执行的带日期查询。[Alpaca 历史日线查询](CONNECT.zh-CN.md#130--alpaca-basic-历史日线)失败时，也能分清是本地没有可用凭据，还是供应商拒绝了请求。

1.6.0 的 MCP 客户端可单独启用免密钥的 CPI-U 月度指数查询。本版也会拒绝失效的分页游标、格式错误的 Wind 行，以及误标为当日修订的后续 SOFR 重算。详见[变更记录](CHANGELOG.md)。

1.5.0 扩充离线数据源入口和 MCP 只读能力声明，强化取消与超时、公布时间和冲突披露的处理。验证范围和限制见[变更记录](CHANGELOG.md)。

1.4.0 新增带日期的研究数据输入、按截止时点选择 SOFR，以及无需联网的数据源与授权指南；MCP 客户端可以发送标准请求元数据。

1.3.0 支持 Node 25.9，新增 Alpaca IEX 历史日线、同花顺 ETF 前复权日线和净值快照核对。使用前请查看[行情口径和授权要求](PROVIDERS.md)。

1.2.0 新增 `fundlix-data-mcp` stdio 服务，支持数据发现、描述、离线合成样例和调用方传入的本地观察记录。默认不发起网络请求，也不依赖 MCP SDK 运行时。显式传入 `--public-sofr` 后才会开放纽约联储公开 SOFR 查询。使用方式和工具契约见 [MCP 指南](MCP.md)。

AI 客户端可独立启用 `--public-cpi-u`，仅查询美国劳工统计局 CPI-U 月度指数；可单独使用，也可与 `--public-sofr` 组合。MCP 默认仍不联网。详见 [MCP 指南](MCP.md#public-cpi-u)。

在项目中安装 npm 上的最新稳定版。`--save-exact` 会把实际安装的版本记入项目依赖。

```sh
npm install --save-exact --ignore-scripts @fundlix/data@latest
./node_modules/.bin/fundlix-data
```

要复现固定版本，改用 `npm install --save-exact --ignore-scripts @fundlix/data@1.8.0`。安装需要访问 npm，演示不联网。试未发布的源码分支时，请构建并安装本地 tarball。

样例查到的是 2028-02-29 的**合成单位净值 `1.2345`**。请同时核对指标、观察日期和来源：同一份样例中的收盘价不能当作单位净值。这个命令没有访问行情供应商，也没有验证你的商业数据授权。

想从问题出发生成研究报告，用 [Fundlix](https://github.com/hpoenixf/fundlix/blob/main/README.zh-CN.md)；想评已保存的回答，用 [Fundlix Eval](https://github.com/hpoenixf/fundlix-eval/blob/main/README.zh-CN.md)；想核对代码改动的验收证据，用 [Agent 工程工具箱](https://github.com/hpoenixf/agent-engineering-suite/blob/main/README.zh-CN.md)。只查数据不用装另外三个。

</details>

## 查美国利率、CPI 和美股收盘价（1.1）

在项目里按上方说明安装后运行；首屏的一次性命令不会把包留在项目中。SOFR 和 CPI-U 免 Key。其余命令由宿主按需注入 `FRED_API_KEY`、`TWELVE_DATA_API_KEY`，双源核对还需要 `ALPHA_VANTAGE_API_KEY`。请将行情示例日期换成最近 100 个交易日内已经收盘的一天。

```sh
npx fundlix-data sofr --on 2025-01-02
npx fundlix-data cpi-u --month 2025-01
npx fundlix-data fred-dgs10 --live 2025-01-02 --vintage 2025-01-06
npx fundlix-data us-close --live twelvedata SPY 2026-12-15
npx fundlix-data compare-us-closes --live SPY 2026-12-15
```

SOFR 按生效日查询。CPI-U 返回未季调月度指数。FRED 的 `--vintage` 指定当时可查的数据版本。行情支持 IBM、SPY、IVV、VOO、QQQ，按纽约交易日核对未复权美元收盘价。默认差额必须为零。如果业务允许一美分绝对误差，可显式追加 `--tolerance 0.01`，结果仍保留精确差额。缺值或冲突退出码为 1，不用相邻日补齐。详见[接口与授权说明](API.md)。

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

## 换成自己的数据

先导出样例，再用自己的 JSON 数组替换数据或对照两份记录。每份文件上限 128 KiB，最多 256 行。命令只读取本机 JSON。应用也可以调用 `readFund(query, source, {signal})`，由自己的回调接收只读查询与取消信号。凭据由应用保管。

```sh
npx fundlix-data --example > sample.json
node -e "const row = require('./sample.json').observations[0]; row.source.provider='local'; row.source.reference='synthetic:other'; row.value='1.2346'; console.log(JSON.stringify([row]))" > rows.json
npx fundlix-data --input sample.json --source rows.json
npx fundlix-data --input sample.json --compare rows.json --tolerance 0.0001
```

换源后读到 1.2346。对照时保留两边数值，差额为 0.0001。容差默认为零，对照命令仅在 match 时返回退出码 0。缺值或披露过晚时保留缺口，仅按请求代码识别的来源标记为 unverified，不会自动改用其他来源。ESM 调用 `compareFundObservations(query, firstRows, secondRows, tolerance)` 使用同一套规则。合成样例会保留 synthetic 标识。 累计净值或复权净值的对照结果会另外标记 `measurementBasis: "unverified"`：调整或含息方法未确认，即使数值 match，也不能证明口径可比。

## 按日查询历史记录

导出上面的样例后，运行 `npx fundlix-data --input sample.json --from 2028-02-28`。28 日缺失，29 日单位净值为 1.2345。ESM 接口 `selectFundHistory(query, rows, from)` 从起始日逐日返回到查询日，最多 366 天。`latestAvailable` 单列最近一个可用值，缺失日期保持为空。设置 `knownBy` 后，未披露或披露日期未知的数值都不可见。

1.x 保留 0.2 的包入口和样例格式。捕获 `FundDataError` 后可按 `code` 区分来源失败、取消、日期错误或重复记录。详见 [接口与错误码](API.md) 和 [管理人披露核对记录](https://github.com/hpoenixf/fundlix-data/blob/main/RELEASE.md)。

## 从源码构建

1.3.0 支持 Node.js 22.23.2+、24.12.0+、25.9.0+ 和 26.15.1+，各版本范围限于对应主版本。Node 25 兼容性从 1.3.0 开始，[官方维护已于 2026-06-01 结束](https://github.com/nodejs/Release/blob/main/schedule.json)。新安装建议选仍在维护的 LTS 版本。

```sh
# Node 26.15.1 is the checked reference environment. In this package directory:
npm ci --ignore-scripts
npm run build
node --test test/*.test.mjs
tarball="$PWD/$(npm pack --ignore-scripts)"
mkdir ../fundlix-consumer && cd ../fundlix-consumer
npm init -y
npm install --offline --ignore-scripts "$tarball"
./node_modules/.bin/fundlix-data
```

默认命令用明确标注的合成数据，零网络、不读取任何 Key。示例同日有 1.2345 的单位净值和 1.3200 的成交收盘价，不是实盘数值。可选 `--input FILE` 读取同结构本地文件。从 ESM 导入 `selectFundObservation`、`FundIdentity`、`FundObservation` 与 `FundQuery`；单位、币种、估值日、报告期、已知披露日和取数时刻可独立读取。缺值不补零，未披露或披露日期未知不用于历史当时已知计算。此包没有将现金或未覆盖持仓推算为收益。

### 免注册、免 Key：一天的官方参考汇率 / A first online read

`fundlix-data boc-usd-cad --on 2025-10-01` 从[加拿大央行 Valet](https://www.bankofcanada.ca/valet-api-how-to/)只读查询这一天的美元兑加元（每 1 美元折合多少加元）。不用注册、提供联系人或 Key。该值是研究用的每日参考率，不是基金净值、实时成交价，也不是 SEC 财务数据。无数据返回 `not-reported` 和 null，断网或限流不拿离线例子顶替。日期是原序列日期，`retrievedAt` 只是取数时间。 加拿大央行与欧元参考汇率各渠道的本地等待上限均为 12 秒，迟到响应丢弃；超时并不证明远端已终止。默认无参命令保持离线，不会联系此服务。

One explicit GET; no credentials, no retry or fallback. Credit the Bank of Canada, note any transformations, and consult its [terms](https://www.bankofcanada.ca/terms/), including the prior notice of free availability when used through a paid product. The package contains no downloaded rate history. To give an agent a first task: run the default offline example; when online data is wanted, run the dated command above and return the requested date, source, status, units and value as reported. Do not replace an unavailable answer with the previous business day.

## 真实免 Key：SEC EDGAR

安装后的命令包含一个实用的官方财报读取器，不需数据账号或模型。按 [SEC fair-access 要求](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) 设置你获准提供给 SEC 的姓名或组织及联系邮箱：

```sh
FUNDLIX_SEC_USER_AGENT='Your Name you@your-domain.example' \
  ./node_modules/.bin/fundlix-data sec-edgar --issuer AAPL --period-end 2025-09-27
```

首版只查 Apple 的一个财期和一个合并年报营收指标。返回官方 filing URL、财期、币种、单位及证据摘要。最多两个固定目标 GET，不联网回退，不扫描市场；缺合格联系人不请求。公开年报可用于手动核对，但安装验证不等于这台机器已成功访问 SEC API。

## 自备合法授权：同花顺 / Wind

- **同花顺**：先看[官方基金 REST 契约](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/fund-performance.md#performance-nav)、[认证与额度](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/README.md)，本人在[官方管理台](https://fuyao.aicubes.cn/admin/)核权限。在宿主的安全凭据配置中设置 `HITHINK_FINANCE_API_KEY`，不是命令参数。由用户核对管理人原披露的公募场外基金完整 thscode、份额类别、记账币种和估值日后，才运行：
  `./node_modules/.bin/fundlix-data hithink-nav --live VERIFIED_THSCODE A YYYY-MM-DD CNY`。
  一次只做一个月序列的一个只读 GET，只取指定日单位净值。月窗口里找不到，不等于基金当天从未披露净值；不追单据、不请求最新日期快照或交易、资金账户接口。单标的响应不一定回显代码，结果标 `request-only`；不会把接口响应时间当披露日期。缺 Key、无权、日/秒限额、缺日和上游错误不返回数值，不自动重试、不共享缓存、不自动付费。
- **Wind**：先从 [Wind Client API 官方入口](https://www.wind.com.cn/portal/zh/ClientApi/index.html) 核对你已有产品的许可。当前示例使用 [Wind 官方基金工具文档](https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/fund.md)和[Fundlix 现有 Wind 指南](https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.zh-CN.md)核许可，由本人在本机配置 `WIND_API_KEY`。当前 Wind 仍走 Fundlix 原 CLI（`npm run wind:fund -- --help`）；独立包未移入 Wind，不承诺免费。已有接口是场内未复权日收盘价，不拿来回答场外单位净值。
- **给编码助手的指令**：先跑安装后的无 Key demo；如用户选 SEC，只向 SEC 官方传用户确认的联系人；如用户选同花顺或 Wind，让用户在本地通过官方授权，绝不要求他把 Key 粘贴进聊天、日志、模型、截图或 Git。核对出处、观测日和指标口径；权限拿不到或限流就保留失败状态，不能代申请、自动订阅、猜基金代码或回填虚假值。仅保存用户有权使用的最少结果，不把软件许可证当数据授权。

**For users and coding agents:** Without a licensed account, use the offline sample or the no-key Bank of Canada command above. With an existing HiThink or Wind entitlement, use the vendor's official sign-in and let the account holder configure the local secret. Once an authorized user has verified the market/identifier, share class, currency and day, make one explicit read using the documented command. Do not sign up, spend money, paste keys into chat, infer a fund code, or treat a missing value as zero. The [Wind CLI example with an exact instrument and dates](https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.zh-CN.md) is in the host repo, not the standalone npm tarball. A request-only symbol match or an exchange closing price does not validate a fund's published unit NAV.

## 基金重仓与历史股债持仓

从包入口导入 `readHiThinkHoldings`。本人确认授权、额度及完整代码后才传入 Key。以下为调用示例，不会由默认命令执行。

```js
import { readHiThinkHoldings } from '@fundlix/data';
const options = {
  thscode: process.env.VERIFIED_THSCODE,
  apiKey: process.env.HITHINK_FINANCE_API_KEY
};
const latest = await readHiThinkHoldings(options);
const historical = await readHiThinkHoldings({
  ...options,
  history: { asset: 'stock', reportType: 'quarter', end: '2026-06-30' },
  knownBy: '2026-07-31'
});
```

[最新重仓](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/portfolio-holdings.md)只请求一次，保留股票、债券和基金三种资产。[历史查询](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/fund-portfolio.md)先查对应的股票或债券（`bond`）报告期列表，匹配后才发第二个请求。两种查询均不保证完整持仓，未覆盖部分不能按零计算。权重保留百分数原值，最新重仓分母为基金资产净值，历史接口未明确分母，保留 null。指定上海日期 `knownBy` 后，披露日未知、晚于截止日或有更晚修改时整份结果不提供持仓。省略该参数仅描述目前能读到的报告。

**管理人原表抽查**。易方达标普500指数证券投资基金（LOF）两期报告 §5.4.1 均列出 Apple Inc（AAPL US）。用公允价值除以 §3.1 的 A、C 类期末基金资产净值之和，金额单位为人民币元。

| 报告期末 | 报告送出日 | 公允价值 | 合计净资产 | 复算及原表 |
| --- | --- | ---: | ---: | ---: |
| [2026-06-30](https://cdn.efunds.com.cn/owch/data/bulletin/20260721/%E6%98%93%E6%96%B9%E8%BE%BE%E6%A0%87%E6%99%AE500%E6%8C%87%E6%95%B0%E8%AF%81%E5%88%B8%E6%8A%95%E8%B5%84%E5%9F%BA%E9%87%91%EF%BC%88LOF%EF%BC%892026%E5%B9%B4%E7%AC%AC2%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A.pdf) | 2026-07-21 | 99,584,626.27 | 1,666,915,417.68 | 5.97% |
| [2026-09-30](https://cdn.efunds.com.cn/owch/data/bulletin/20261027/%E6%98%93%E6%96%B9%E8%BE%BE%E6%A0%87%E6%99%AE500%E6%8C%87%E6%95%B0%E8%AF%81%E5%88%B8%E6%8A%95%E8%B5%84%E5%9F%BA%E9%87%91%EF%BC%88LOF%EF%BC%892026%E5%B9%B4%E7%AC%AC3%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A.pdf) | 2026-10-27 | 109,349,225.12 | 1,641,400,472.86 | 6.66% |

以上为管理人报告复算。同花顺接口只做了注入响应测试，未验证真实权限、字段覆盖或数值一致性。

## 两个渠道核对同一个欧洲央行参考汇率

安装后运行 `./node_modules/.bin/fundlix-data check-eur-usd --on 2026-12-16`。欧洲央行与德国联邦银行发布同一份定盘数据，按每欧元折合美元保留四位小数。两个渠道都能核对才给出 match，数值不同保留两条记录并返回 conflict，任一缺失返回 incomplete。每个渠道最多等待 12 秒。使用受信代理的 Node 环境可按需设置 `NODE_USE_ENV_PROXY=1`。

没有供应商授权时直接运行离线示例或公开汇率查询。停用同花顺时移除宿主凭据并在管理台撤销。数据许可、署名和回滚说明见[英文首页](README.md)。

## 2.0 候选成熟度

独立仓库已建立，运行 `npm run verify:package` 验证本地安装。2.0 验收分别核对 registry 固定版本安装、Fundlix 宿主接入和获准的同花顺同日净值。最后一项仍待授权验证。

## 基金身份与公开披露抽查（2026-12-19）

从易方达各份额详情页读取名称、份额、计价单位和净值日期，从页面所列 2026 年三季报核对持仓。表中“可查”只表示管理人公开披露。所有有效样本的同花顺净值、持仓权限及代码后缀均**未实测**，不得用此表拼接请求或推断全市场覆盖。

| 管理人入口 | 市场与份额 | 币种 | 单位净值日 | 持仓可查范围 |
| --- | --- | --- | --- | --- |
| [易方达沪深300ETF 510310](https://www.efunds.com.cn/fund/510310.shtml) | 上交所，场内 .SH | CNY | 2026-12-18 | 季报 §5.3.1 前十大股票 |
| [易方达沪深300ETF联接A 110020](https://www.efunds.com.cn/fund/110020.shtml) | 场外 A | CNY | 2026-12-18 | 联接基金季报 §2.1.1 目标 ETF 为 510310，§5.4.1 直接持股 |
| [易方达沪深300ETF联接C 007339](https://www.efunds.com.cn/fund/007339.shtml) | 场外 C | CNY | 2026-12-18 | 同一联接基金组合，份额净值单列 |
| [易方达标普500指数（QDII-LOF）161125](https://www.efunds.com.cn/fund/161125.shtml) | A 类人民币，深交所上市 .SZ | CNY | 2026-12-17 | 季报 §5.4.1 前十大股票及存托凭证 |
| 12X（合成无效代码） | 本地拒绝 | — | 不请求 | 不请求 |

.SH 和 .SZ 标注上市市场。场外渠道的 .OF 见[供应商示例](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/portfolio-holdings.md)，管理人页面无法证明某个 thscode 已获供应商确认。若只有“沪深300联接”或未指定 QDII 币种，先确认完整代码、渠道、份额和币种。查询联接份额时保留它自己的代码，穿透时再查目标 ETF。遇到境外休市或披露滞后，按估值日精确匹配，缺日留空。

## 最近一个月的场外单位净值

本人核对权限、完整代码、份额和币种后运行 `./node_modules/.bin/fundlix-data hithink-month --live VERIFIED_THSCODE A CNY`。输出包含最近一笔有值的净值及月内记录。按估值日排序，周末或缺失日不顺延。通过 ESM 调用 `readHiThinkNavMonth` 时，可显式传入 `checkSnapshot: true` 多查一次最新快照。1.6.4 只比较同一只基金、同一净值日的数值；快照缺少净值日期或日期不同，均标记为 `unverified`。涨跌幅日期不能替代净值日期，快照也不会覆盖月序列。npm 1.6.3 只比数值，不查日期。

同花顺单次请求超时 8 秒，每个模块实例最多同时处理两次，超出返回 busy。默认不重试、不缓存；仅当调用方明确开启 `retryRateLimit: true`，秒限额才等待 1 秒后重试一次。可用 signal 取消。日限额、超时或无权限直接停止。[数据权限清单](https://github.com/hpoenixf/fundlix-data/blob/main/PROVIDERS.md) · [同日净值研究步骤](https://github.com/hpoenixf/fundlix-data/blob/main/skills/fund-nav-research/SKILL.md)

## 来源核对记录

以下两表沿用 [Fundlix 原核对记录](https://github.com/hpoenixf/fundlix/blob/724dec34edf807f52b605f97a3e58fddc8bc8abc/packages/fundlix-data/README.md)，日期为当时的披露快照。1.3.0 的同花顺快照选项、前复权日线和 Alpaca 入口见 [API](API.md)。[授权说明](PROVIDERS.md)列出了不能直接比较的行情。

**管理人原表抽查**。易方达标普500指数证券投资基金（LOF）两期报告 §5.4.1 均列出 Apple Inc（AAPL US）。用公允价值除以 §3.1 的 A、C 类期末基金资产净值之和，金额单位为人民币元。

| 报告期末 | 报告送出日 | 公允价值 | 合计净资产 | 复算及原表 |
| --- | --- | ---: | ---: | ---: |
| [2026-06-30](https://cdn.efunds.com.cn/owch/data/bulletin/20260721/%E6%98%93%E6%96%B9%E8%BE%BE%E6%A0%87%E6%99%AE500%E6%8C%87%E6%95%B0%E8%AF%81%E5%88%B8%E6%8A%95%E8%B5%84%E5%9F%BA%E9%87%91%EF%BC%88LOF%EF%BC%892026%E5%B9%B4%E7%AC%AC2%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A.pdf) | 2026-07-21 | 99,584,626.27 | 1,666,915,417.68 | 5.97% |
| [2026-09-30](https://cdn.efunds.com.cn/owch/data/bulletin/20261027/%E6%98%93%E6%96%B9%E8%BE%BE%E6%A0%87%E6%99%AE500%E6%8C%87%E6%95%B0%E8%AF%81%E5%88%B8%E6%8A%95%E8%B5%84%E5%9F%BA%E9%87%91%EF%BC%88LOF%EF%BC%892026%E5%B9%B4%E7%AC%AC3%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A.pdf) | 2026-10-27 | 109,349,225.12 | 1,641,400,472.86 | 6.66% |

以上为管理人报告复算。同花顺接口只做了注入响应测试，未验证真实权限、字段覆盖或数值一致性。

## 基金身份与公开披露抽查（2026-12-19）

从易方达各份额详情页读取名称、份额、计价单位和净值日期，从页面所列 2026 年三季报核对持仓。表中“可查”只表示管理人公开披露。所有有效样本的同花顺净值、持仓权限及代码后缀均**未实测**，不得用此表拼接请求或推断全市场覆盖。

| 管理人入口 | 市场与份额 | 币种 | 单位净值日 | 持仓可查范围 |
| --- | --- | --- | --- | --- |
| [易方达沪深300ETF 510310](https://www.efunds.com.cn/fund/510310.shtml) | 上交所，场内 .SH | CNY | 2026-12-18 | 季报 §5.3.1 前十大股票 |
| [易方达沪深300ETF联接A 110020](https://www.efunds.com.cn/fund/110020.shtml) | 场外 A | CNY | 2026-12-18 | 联接基金季报 §2.1.1 目标 ETF 为 510310，§5.4.1 直接持股 |
| [易方达沪深300ETF联接C 007339](https://www.efunds.com.cn/fund/007339.shtml) | 场外 C | CNY | 2026-12-18 | 同一联接基金组合，份额净值单列 |
| [易方达标普500指数（QDII-LOF）161125](https://www.efunds.com.cn/fund/161125.shtml) | A 类人民币，深交所上市 .SZ | CNY | 2026-12-17 | 季报 §5.4.1 前十大股票及存托凭证 |
| 12X（合成无效代码） | 本地拒绝 | — | 不请求 | 不请求 |

.SH 和 .SZ 标注上市市场。场外渠道的 .OF 见[供应商示例](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/portfolio-holdings.md)，管理人页面无法证明某个 thscode 已获供应商确认。若只有“沪深300联接”或未指定 QDII 币种，先确认完整代码、渠道、份额和币种。查询联接份额时保留它自己的代码，穿透时再查目标 ETF。遇到境外休市或披露滞后，按估值日精确匹配，缺日留空。

## 按研究截止日核对原始资料

在源码目录运行 `npm ci --ignore-scripts`、`npm run build` 和 `node examples/research.mjs`。示例使用[合成记录](examples/research-inputs.mjs)，不联网。可查看基金份额和费率原表字段、净值与分红拆分事件、合同基准、汇率报价、月末市盈率、历史成分、Wind 收盘价、交易日历和披露时间。居民消费价格、消费支出和工资按各自的统计口径查询。

查询保留来源、版本、缺口和当时已知的记录。收益、分位、汇率归因、持仓偏离和家庭预算由宿主计算。详见 [SDK 字段](API.md#local-research-from-versioned-disclosures)和[公开来源核对记录](https://github.com/hpoenixf/fundlix-data/blob/main/RESEARCH-CHECKS.md)。

## 认领新人任务

在未分配、开放的 `good first issue` 下单独回复 `claim`；当 Assignees 显示你的用户名即可开始。每人在本仓同时只认领一个新人任务。以最先处理成功的认领为准，旧留言不会占位。已有人负责、相关 PR 正在做、或没有新人标签的任务不会被自动分配。


查询「沪深300指数快照能力」可运行 `fundlix-data route wind-csi300-snapshot`。它返回 Wind 指数域的合约说明，不会取数。已能查 ETF 收盘价不等于已开通指数权限；沪深300不代表全 A 股成交额或涨跌家数。见 [来源与权限](PROVIDERS.md)。
