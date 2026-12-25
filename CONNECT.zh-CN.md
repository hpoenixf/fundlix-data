# 从第一条数据到配置自己的 API Key

[English](CONNECT.md) · [中文首页](README.zh-CN.md) · [接口说明](API.md)

先选一个你要回答的问题。查隔夜利率、美国 CPI 或汇率可以跳过注册。查 SPY 收盘价只需一家行情源。只有核对两个报价才需要两枚 Key。

## 先试「这是基金净值，还是场内收盘价？」

这道题用包里的虚构数据。[直接在终端试](#1-先在本机试一条)不需要数据 Key 或模型账户。你也可以把下面这段复制给已有的 Codex 或 Claude Code：

```text
用 @fundlix/data 1.7.0 自带的离线样例回答：2028-02-29 的单位净值是多少？为什么不能拿同一份样例里的场内收盘价替代？
在空目录安装固定版本后运行 ./node_modules/.bin/fundlix-data，只读本机样例；不要访问数据供应商或提示我配置 Key。
报告数值、指标、日期和来源类型，并明确这是 synthetic 样例，不是实际基金净值。
```

### 准备查真实数据时，再复制这段

把第一行换成自己的问题即可。不要在对话里附上 Key。

```text
我想查询 2025-01-02 的美国十年期国债收益率，按 2025-01-06 当时可见的数据核对。

请用 @fundlix/data 1.7.0 帮我在当前项目完成这一个只读任务。
先检查 Node 版本和现有依赖。若未安装，在新的临时目录安装固定版本，运行离线样例和 --help。
阅读包内 CONNECT.zh-CN.md，说明需要哪个来源、什么权限、是否有免 Key 方案。
只检查相关环境变量有没有值。缺少时给我官方申请链接、菜单位置和变量名，
让我自己登录、确认条款并在可信终端或密钥管理器设置。不要读取或展示密钥，
不要让我把 Key 发到聊天，不要打印完整请求地址、环境、授权头或原始响应。
不要开通付费、交易权限，不要把授权数据发给模型或第三方。
如果你的进程拿不到我刚配置的变量，给出一条让我在同一终端运行的命令。
授权后只执行目标查询一次。区分安装成功、凭据存在、真实取数和数据是否符合问题。
仅报告允许分享的状态、来源链接、观测日、版本、单位和抓取时间。缺值不补零、不换日期。
```

**换成双源核对时**，可将第一行替换为以下要求。

```text
核对 SPY 在最近一个已收盘的纽约交易日的未复权美元收盘价。
先确定交易日，再用 Alpha Vantage 和 Twelve Data 各查一次。
默认零容差，保留原始差额。一边缺失就报告 incomplete，不用其他交易日代替。
```

## 1. 先在本机试一条

推荐 Node.js 24.24.0。在空目录运行；已有项目可以跳过初始化。

```sh
node --version
npm init -y
npm install --save-exact --ignore-scripts @fundlix/data@1.7.0
./node_modules/.bin/fundlix-data
```

应看到 2028-02-29 的单位净值 `1.2345`，`observation.source.reference` 为 `synthetic:unit-nav`。安装从 npm 下载，最后一条命令只读包内样例，不访问数据供应商。它不证明任何实盘行情或授权可用。

**想试一条真实公开数据？** `./node_modules/.bin/fundlix-data sofr --on 2025-01-02` 会访问纽约联储，不需要 Key。核对 `status` 为 `available`、`series` 为 `SOFR`、`observedOn` 为请求日。也可用 `cpi-u --month 2025-01` 查 2025 年 1 月的美国 CPI-U 指数，或用 `boc-usd-cad --on 2025-01-02` 查历史参考汇率。若只想验安装，跳过这一步。

在 1.7.0 中，运行 `node node_modules/@fundlix/data/examples/research.mjs --columns` 即可用合成数据检查两列基金数据是否同口径，包括 A/C 混用、净值与价格混用、晚披露修订、已含息序列不能重复加现金分红。无需 Key、模型或供应商调用。详见[数据口径核对接口](API.md#check-whether-two-fund-data-columns-can-be-compared)。

## 2. 按任务找 Key

| 任务 | 官方入口及操作 | 交给程序的变量 |
|---|---|---|
| 美国十年期国债收益率 | [FRED API Keys](https://fredaccount.stlouisfed.org/apikeys) → 登录，可选 Google → 先查看应用说明。没有本应用的 Key 就选 **Request API Key**，如实填写用途并阅读[条款](https://fred.stlouisfed.org/docs/api/terms_of_use.html)。回到列表，按应用说明找到新行。每个应用单独申请。 | `FRED_API_KEY` |
| 美股或 ETF 近期日线 | [Alpha Vantage 免费申请](https://www.alphavantage.co/support/#api-key) → 选择真实身份，填写项目或机构及邮箱 → **Get Free API Key**。在成功提示中保存 Key 后再关页。已申请过但找不到时联系官方支持。 | `ALPHA_VANTAGE_API_KEY` |
| 美股或 ETF 指定日收盘价 | [Twelve Data 注册](https://twelvedata.com/register)，可选 Google → [账户的 API keys](https://twelvedata.com/account/api-keys) → 找到 **Secret key** → **Reveal**，保存后点 **Hide key**。先核对当前套餐的市场覆盖和额度。 | `TWELVE_DATA_API_KEY` |
| 国内场外基金净值或已披露持仓 | [同花顺金融数据 API](https://fuyao.aicubes.cn/admin/) → 同花顺账号登录。扫码方式用同花顺 APP。先看「已创建 API Key」，需要新建时点「创建 API Key」，输入如 fundlix-personal 的别名并签发。问财凭据不可直接替代。 | `HITHINK_FINANCE_API_KEY` |
| Wind 场内基金收盘价 | [Wind AI 金融市场](https://aifinmarket.wind.com.cn/#/user/overview) → 登录后返回用户概览查看 API Key，核对基金 MCP 授权。使用 [Fundlix 主仓库的 Wind 命令](https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.zh-CN.md)。独立包没有 Wind 子命令。 | `WIND_API_KEY`，仅主仓库使用 |

FRED 个人用途示例，仅在符合实际用途时使用。

> Personal research with Fundlix. I will check historical US Treasury yields, retain observation dates and cite the source. No public redistribution.

[SEC EDGAR](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) 无需 Key，但会收到你提供的联系信息。确认后将应用名称和真实联系邮箱用空格分开，设置为 `FUNDLIX_SEC_USER_AGENT`，再运行 `npx fundlix-data sec-edgar --issuer AAPL --period-end 2025-09-27`。

## 3. 让命令读到 Key

本地临时试用可在 macOS 或 Linux 的 Bash、Zsh 里逐段运行。第一段等待你粘贴 FRED Key 并回车，输入不回显。不要把密钥直接写进命令。关闭终端前用最后一行清除变量。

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

其他来源按表替换变量名和查询命令。双源核对前在同一终端分别设置两个行情变量。不要把设置密钥的命令放在开启追踪的脚本里。CLI 读取当前进程环境，不自动读取 .env。已运行的编辑器、Agent 和远端进程不会自动继承另一个终端的新变量。

服务端可用 OpenBao 或已有的密钥管理器。由管理员将各家 Key 分开存放，运行任务的身份只读所需路径，宿主在执行机上按表注入对应子进程。CLI 不自行登录 OpenBao。不要将管理员 Token 传给数据包。FRED 和 Alpha Vantage 的官方请求会在查询参数中携带 Key，请关闭请求 URL 日志。Twelve Data 使用授权头。若发生泄漏，请到签发平台撤销并更换。

## 4. 确认结果对得上

以下行情示例先将日期换成最近 100 个交易日内的已收盘日期。只运行你需要的一条。双源命令本身就会各请求一次。

```sh
./node_modules/.bin/fundlix-data us-close --live alphavantage SPY 2026-12-15
./node_modules/.bin/fundlix-data us-close --live twelvedata SPY 2026-12-15
./node_modules/.bin/fundlix-data compare-us-closes --live SPY 2026-12-15
```

同花顺示例为 `./node_modules/.bin/fundlix-data hithink-month --live VERIFIED_THSCODE A CNY`。先向基金管理人核对完整代码、市场后缀、份额和币种，再替换占位符。场内价格不能代替场外单位净值。

| 看到什么 | 下一步 |
|---|---|
| `available` | 核对标的、日期、单位和来源。FRED 的 vintage 是数据版本，SOFR 按生效日，CPI-U 是指数。 |
| `forbidden` | 在实际运行终端检查变量是否非空，再核对账户及接口权限。缺 Key 也会触发此状态。 |
| `missing` 或 `incomplete` | 检查交易日、历史窗口和双源各边状态。未请求时检查两个 Key 是否都存在。 |
| `conflict` | 两边都返回了价格。核对口径与精度，查看 difference。仅在业务事先允许时使用绝对美元容差。 |
| `rate-limited`、`daily-limited` | 等供应商额度恢复，避免重复请求。 |
| `timeout`、`unavailable`、`invalid-response` | 检查执行机网络、供应商状态和返回契约。仅分享已脱敏的状态码。 |

[接口与字段](API.md) · [来源使用边界](PROVIDERS.md)

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

### 1.3.0 · Alpaca Basic 历史日线

先核对[地区和账户权限、行情方案](https://docs.alpaca.markets/us/docs/about-market-data-api)，仅在已有授权的本机注入 `APCA_API_KEY_ID` 和 `APCA_API_SECRET_KEY`。安装上面固定的版本后执行以下命令。

```sh
./node_modules/.bin/fundlix-data us-close --live alpaca IVV 2025-06-12
```

输出是 IEX 单市场的美元未复权日收盘价，时间戳表示纽约当日的日线起点。1.6.2 返回 `forbidden` 时看 `reason`：`credentials-required` 是本地凭据不完整或格式不对，请求没有发出；`provider-forbidden` 是供应商返回 401/403，请核对密钥和 IEX 行情权限。429 返回 `rate-limited`，不要连续重试；未结束的纽约日期返回 `historical-only`，缺日不借用前一天。不要混用分红或拆股调整后的价格。命令行 JSON 的 `nextStep` 给出下一步，`offlineExample` 是可手动运行的合成示例，不会自动请求或替代真实行情。移除两个变量即可禁用。离线可运行 `./node_modules/.bin/fundlix-data` 看合成基金样例。授权边界与 [Yahoo Finance 暂不自动接入的依据](PROVIDERS.md)见来源说明。

## 离线找入口

在第 1 步安装了固定版本的项目目录中，`./node_modules/.bin/fundlix-data route` 展示支持的问法，`./node_modules/.bin/fundlix-data route "同花顺场外基金单位净值"` 查询单个入口。查询不读取密钥，不发请求。不支持的问法返回 `unsupported`，退出码为 1。默认演示使用合成数据。场内收盘价不能代替场外单位净值。

**想查全 A 股的成交额或涨跌家数？** 在包含此指引的版本运行 `./node_modules/.bin/fundlix-data route "今天A股全市场成交额"`，或把问题换成“今天A股全市场涨跌家数”。退出码仍为 1：没有经核实的跨市场观测值。`guidance.venuePages` 仅列沪、深、北三所的人工核对入口，不抓行情，也不授予数据使用权。先对齐交易日、盘中或收盘时点、证券范围和单位。[深交所 2025 年 12 月原表](https://docs.static.szse.cn/www/market/periodical/month/W020260107516671606751.html)把人民币元计的“股票成交金额”和“总成交金额”分列，但没把前者标作“仅 A 股”。指数涨跌同样不是上涨、下跌股票的家数。

| 传给 `./node_modules/.bin/fundlix-data route` 的问法 | 入口 | 官方指引 | 执行环境变量名 |
| --- | --- | --- | --- |
| 沪深300指数快照能力 | owner-contract-only | https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md | — |
| 主要A股指数快照能力 | owner-contract-only | https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md | — |
| 指数成分涨跌家数查询能力 | owner-contract-only | https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index-indicators.md | — |
| 查询 SOFR | standalone | https://www.newyorkfed.org/markets/reference-rates/sofr | — |
| 美国 CPI-U 指数 | standalone | https://data.bls.gov/timeseries/CUUR0000SA0 | — |
| 欧洲央行每欧元兑美元参考汇率 | standalone | https://data.ecb.europa.eu/ | — |
| 美国十年期国债收益率历史版本 | standalone | https://fredaccount.stlouisfed.org/apikeys | FRED_API_KEY |
| 苹果公司 SEC 年报营业收入 | standalone | https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data | FUNDLIX_SEC_USER_AGENT |
| 同花顺场外基金单位净值 | standalone | https://fuyao.aicubes.cn/admin/ | HITHINK_FINANCE_API_KEY |
| Wind 未复权收盘价 | fundlix-host | https://aifinmarket.wind.com.cn/#/user/overview | WIND_API_KEY |
| 加拿大央行美元兑加元 | standalone | https://www.bankofcanada.ca/rates/exchange/daily-exchange-rates/ | — |
| Alpaca IEX 历史收盘价 | standalone | https://docs.alpaca.markets/us/docs/about-market-data-api | APCA_API_KEY_ID, APCA_API_SECRET_KEY |

用 1.6.1 运行 `./node_modules/.bin/fundlix-data route alpaca-iex-close`，可离线查看 IEX 美元未复权收盘价的入口。它只代表一个交易场所，不是美国全市场报价。查入口不需要凭据，另行查询历史行情才需要已有授权的两项凭据。npm 1.6.0 尚无这条导航，请直接使用上面的 Alpaca 历史日线命令。

从 1.6.0 起，可离线运行 `./node_modules/.bin/fundlix-data route sofr`、`./node_modules/.bin/fundlix-data route cpi-u`、`./node_modules/.bin/fundlix-data route check-eur-usd`、`./node_modules/.bin/fundlix-data route fred-dgs10` 或 `./node_modules/.bin/fundlix-data route sec-edgar`。旧版 1.4.1 的 route 目录对这些新增入口返回 `unsupported`，但直接查询命令已存在（见 `--help`）。对于 standalone 入口，返回的 `next` 是命令模板。将开头的可执行文件名替换为 `./node_modules/.bin/fundlix-data`，直接使用当前项目已安装的版本，无需全局安装或查找时再次下载。只有另行执行数据查询才会联网；Wind 的宿主链接是阅读材料，不是独立 CLI 命令。美国 CPI-U 是未经季调的月度指数（1982–84 = 100），不是通胀百分比。1.6.4 会向 BLS 请求指定年份，不用邻月替代。如果仍用 1.6.3，它只查最近三年的滚动窗口；较早月份返回 `missing`，不等于 BLS 从未公布这个月。汇率单位是每欧元兑多少美元。欧洲央行和德国央行分发的是**同一个定盘值**，比对一致只能说明两个渠道相符，不是两份独立报价。

另行核对权限和日期后再运行返回的命令。FRED 示例指定了历史数据版本日期，需要已有 API Key；SEC 不需要账号或 API Key，但需要用户批准向 SEC 发送的 User-Agent 联系信息，目前明确支持 AAPL。离线查找入口不会读取这些变量或联系数据源。同花顺示例需先在终端设置 THSCODE，填写已核实的场外人民币 A 类完整代码及后缀，示例日期为 2026 年 9 月 30 日。Wind 只返回主仓入口，独立包不会执行 Wind 命令。
