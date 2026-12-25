// Only public navigation information belongs here. No provider or environment discovery.
export const routes = [
  {
    id: 'wind-csi300-snapshot',
    questions: ['CSI 300 index snapshot capability', '沪深300指数快照能力'],
    entry: 'owner-contract-only', metric: 'csi-300-index-snapshot', liveInDataPackage: false,
    accountRequired: true, permission: 'wind-index-owner-entitlement-unverified', variables: [],
    official: 'https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md',
    next: 'Verify index_data/get_index_price_indicators in the authorized owner host. No standalone live command.'
  },
  {
    id: 'wind-major-index-snapshots',
    questions: ['Major China index snapshot capabilities', '主要A股指数快照能力'],
    entry: 'owner-contract-only', metric: 'major-china-index-snapshots', liveInDataPackage: false,
    accountRequired: true, permission: 'wind-index-owner-entitlement-unverified', variables: [],
    official: 'https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index.md',
    next: 'Inspect each entitled index independently in the authorized owner host; no standalone live command or market-wide totals.'
  },
  {
    id: 'wind-index-breadth',
    questions: ['Index constituent breadth capability', '指数成分涨跌家数查询能力'],
    entry: 'owner-contract-only', metric: 'index-constituent-breadth', liveInDataPackage: false,
    accountRequired: true, permission: 'wind-index-owner-entitlement-unverified', variables: [],
    official: 'https://github.com/Wind-Alice/AliceMarket/blob/ab8fa4cfc7904fa28d2a7297cd293d192eda3b5e/skills/wind-mcp-skill/references/index-indicators.md',
    next: 'Verify explicitly entitled constituent counts for each index; no standalone live command or market-wide totals.'
  },
  {
    id: 'sofr',
    questions: ['SOFR', '查询 SOFR', 'Where can I find SOFR?', '如何查询 SOFR？'],
    entry: 'standalone',
    metric: 'overnight-rate-percent',
    accountRequired: false,
    permission: 'public',
    variables: [],
    official: 'https://www.newyorkfed.org/markets/reference-rates/sofr',
    next: 'fundlix-data sofr --on 2025-01-02'
  },
  {
    id: 'cpi-u',
    questions: ['US CPI-U index', '美国 CPI-U 指数'],
    entry: 'standalone',
    metric: 'us-monthly-unadjusted-cpi-u-index',
    accountRequired: false,
    permission: 'public',
    variables: [],
    official: 'https://data.bls.gov/timeseries/CUUR0000SA0',
    next: 'fundlix-data cpi-u --month 2026-01'
  },
  {
    id: 'check-eur-usd',
    questions: ['ECB USD per EUR reference rate', '欧洲央行每欧元兑美元参考汇率'],
    entry: 'standalone',
    metric: 'usd-per-eur-one-ecb-fixing',
    accountRequired: false,
    permission: 'public',
    variables: [],
    official: 'https://data.ecb.europa.eu/',
    next: 'fundlix-data check-eur-usd --on 2026-01-05'
  },
  {
    id: 'fred-dgs10',
    questions: ['US ten-year Treasury yield vintage', '美国十年期国债收益率历史版本'],
    entry: 'standalone',
    metric: 'ten-year-treasury-yield-percent',
    accountRequired: true,
    permission: 'fred-api-key',
    variables: ['FRED_API_KEY'],
    official: 'https://fredaccount.stlouisfed.org/apikeys',
    next: 'fundlix-data fred-dgs10 --live 2025-01-02 --vintage 2025-01-06'
  },
  {
    id: 'sec-edgar',
    questions: ['Apple annual revenue SEC filing', '苹果公司 SEC 年报营业收入'],
    entry: 'standalone',
    metric: 'annual-revenue-usd',
    accountRequired: false,
    permission: 'public-contact-required',
    variables: ['FUNDLIX_SEC_USER_AGENT'],
    official: 'https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data',
    next: 'fundlix-data sec-edgar --issuer AAPL --period-end 2025-09-27'
  },
  {
    id: 'hithink-nav',
    questions: [
      'HiThink OTC fund unit NAV',
      '同花顺场外基金单位净值',
      '如何查询同花顺场外基金单位净值？'
    ],
    entry: 'standalone',
    metric: 'otc-unit-nav',
    accountRequired: true,
    permission: 'hithink-fund-nav',
    variables: ['HITHINK_FINANCE_API_KEY'],
    official: 'https://fuyao.aicubes.cn/admin/',
    next: 'fundlix-data hithink-nav --live "${THSCODE:?verify the OTC code and suffix}" A 2026-09-30 CNY'
  },
  {
    id: 'wind-close',
    questions: [
      'Wind unadjusted close',
      'Wind 未复权收盘价',
      'Wind 场内基金未复权收盘价',
      '如何查询 Wind 未复权收盘价？'
    ],
    entry: 'fundlix-host',
    metric: 'listed-fund-unadjusted-close',
    accountRequired: true,
    permission: 'wind-fund-mcp',
    variables: ['WIND_API_KEY'],
    official: 'https://aifinmarket.wind.com.cn/#/user/overview',
    next: 'https://github.com/hpoenixf/fundlix/blob/main/docs/wind-fund-mcp.md'
  },
  {
    id: 'boc-usd-cad',
    questions: ['Bank of Canada USD/CAD', '加拿大央行美元兑加元'],
    entry: 'standalone',
    metric: 'cad-per-usd',
    accountRequired: false,
    permission: 'public',
    variables: [],
    official: 'https://www.bankofcanada.ca/rates/exchange/daily-exchange-rates/',
    next: 'fundlix-data boc-usd-cad --on 2025-01-02'
  },
  {
    id: 'alpaca-iex-close',
    questions: ['Alpaca IEX historical close', 'Alpaca IEX 历史收盘价'],
    entry: 'standalone',
    metric: 'us-historical-iex-unadjusted-close-usd',
    accountRequired: true,
    permission: 'alpaca-iex-market-data',
    variables: ['APCA_API_KEY_ID', 'APCA_API_SECRET_KEY'],
    official: 'https://docs.alpaca.markets/us/docs/about-market-data-api',
    next: 'fundlix-data us-close --live alpaca IVV 2025-06-12'
  }
] as const;
const normalize = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
// Manual navigation for explicitly market-wide metrics, not a data route. Do
// not map ETFs, index turnover, or a narrower two-venue request to this scope.
const marketWideMetrics = [
  { metric: 'turnover', aliases: ['a-share market turnover', '今天a股全市场成交额', 'a股全市场成交额'] },
  { metric: 'advancers-and-decliners', aliases: ['a-share market breadth', '今天a股全市场涨跌家数', 'a股全市场涨跌家数'] }
] as const;
const venuePages = [
  { venue: 'SSE', url: 'https://www.sse.com.cn/market/stockdata/overview/day/' },
  { venue: 'SZSE', url: 'https://www.szse.cn/market/' },
  { venue: 'BSE', url: 'https://www.bse.cn/static/statisticdata.html' }
] as const;
export function findRoute(question?: string) {
  const meta = {
    schema: 'fundlix-data-route@1',
    offline: true,
    sampleIsMarketData: false,
    closeIsUnitNav: false
  };
  if (question === undefined) return { ...meta, status: 'catalog', routes };
  const key = normalize(question);
  const route = routes.find((r) => [r.id, ...r.questions].some((a) => normalize(a) === key));
  if (route) return { ...meta, status: 'supported', route };
  const unsupported = { ...meta, status: 'unsupported', route: null };
  const metric = marketWideMetrics.find(({ aliases }) =>
    aliases.some((alias) => alias === key.replace(/[?？]$/u, '')));
  if (!metric) return unsupported;
  return { ...unsupported, guidance: { metric: metric.metric, observation: null,
    reason: 'no-verified-cross-venue-source', venuePages,
    note: key.startsWith('a-share') ?
      'Check each venue’s date, session, share universe and units. Stock turnover may include non-A shares. An index move is not a count of advancing or declining stocks.' :
      '分交易所核对日期、盘中或收盘口径、A 股范围及单位。股票总额不一定是 A 股成交额，指数涨跌也不是涨跌家数。'
  } };
}
