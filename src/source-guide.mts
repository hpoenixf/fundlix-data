// Only public navigation information belongs here. No provider or environment discovery.
export const routes = [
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
  }
] as const;
const normalize = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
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
  return route
    ? { ...meta, status: 'supported', route }
    : { ...meta, status: 'unsupported', route: null };
}
