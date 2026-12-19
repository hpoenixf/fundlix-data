// All values, contracts, identifiers and dates below are synthetic test inputs.
// Never use these figures as actual product terms or market observations.
export const publication = (source, disclosedOn = '2026-01-10') => ({
  source: 'synthetic:' + source,
  revision: 'v1',
  disclosedOn,
  retrievedAt: '2026-03-05T10:00:00.000Z'
});
export const knownBy = '2026-02-01';
const fxRule = {
  timeZone: 'Asia/Shanghai',
  fixing: '16:00',
  rateType: 'closing-mid',
  rule: 'valuation-day closing mid'
};
export const profile = {
  ...publication('prospectus', '2024-03-01'),
  fund: { market: 'CN-OTC', code: '999991', shareClass: 'A' },
  currency: 'CNY',
  name: 'Synthetic overseas index fund',
  parentId: 'demo-parent',
  listedAs: null,
  targetEtf: null,
  inception: '2024-03-01',
  effectiveOn: '2024-03-01',
  trackingIndex: 'DEMO-US',
  benchmark: {
    text: 'Demo USD total-return index',
    id: 'DEMO-TR',
    basis: 'total-return',
    currency: 'USD'
  },
  distribution: 'cash',
  annualPercent: { management: 0.5, custody: 0.1, salesService: 0, allIn: null },
  transactionPercent: { subscription: 1, redemption: null },
  fx: { hedged: false, ...fxRule }
};
export const sibling = {
  ...profile,
  fund: { ...profile.fund, code: '999992', shareClass: 'C' },
  annualPercent: { ...profile.annualPercent, salesService: 0.3 },
  transactionPercent: { subscription: 0, redemption: null }
};
export const domestic = {
  ...profile,
  benchmark: { ...profile.benchmark, text: 'Demo total return in CNY', currency: 'CNY' },
  fx: null
};
const levels = (first, last) => ({
  start: { on: '2024-12-31', value: first },
  end: { on: '2025-12-31', value: last }
});
export const annual = {
  year: 2025,
  knownBy,
  profile: domestic,
  boundaries: { ...publication('calendar'), priorYearEnd: '2024-12-31', yearEnd: '2025-12-31' },
  fund: {
    ...publication('nav'),
    currency: 'CNY',
    identity: profile.fund,
    ...levels(100, 102),
    basis: 'unit-nav',
    distributions: [{ on: '2025-12-31', perShare: 3 }]
  },
  benchmark: {
    ...publication('benchmark'),
    ...levels(100, 104),
    currency: 'CNY',
    id: 'DEMO-TR',
    basis: 'total-return'
  }
};
export const overseas = {
  ...annual,
  profile,
  benchmark: {
    ...annual.benchmark,
    ...levels(100, 110),
    currency: 'USD',
    hedged: false,
    multiCurrency: false
  },
  fx: { ...publication('fx'), ...fxRule, quote: 'CNY-per-USD', ...levels(7, 6.65) }
};
const lastTradingDays = ['2025-09-30', '2025-10-31', '2025-11-28', '2025-12-31'];
export const valuation = {
  knownBy: '2026-01-15',
  calendar: { ...publication('month-end-calendar'), lastTradingDays },
  observations: lastTradingDays.map((observedOn, i) => ({
    ...publication('index-pe'),
    observedOn,
    index: '000300.SH',
    metric: 'PE-TTM',
    aggregation: 'ratio-of-totals',
    lossTreatment: 'exclude',
    value: [8, 10, 12, 10][i]
  }))
};
const denominator = 'fund-net-assets';
const holdings = (weightPercent) => [
  { security: '999901.SH', name: 'Old name', weightPercent },
  { security: '999902.SZ', name: 'Other', weightPercent: 100 - weightPercent }
];
const etf = {
  ...domestic,
  fund: { market: 'SSE', code: '999990', shareClass: null },
  listedAs: '999990.SH',
  trackingIndex: 'DEMO-CN'
};
export const weights = {
  profile: etf,
  on: '2025-12-31',
  knownBy,
  portfolio: {
    ...publication('fund-report'),
    fund: etf.fund,
    currency: 'CNY',
    reportPeriodEnd: '2025-12-31',
    coverage: 'complete',
    holdings: holdings(6).map((row) => ({
      ...row,
      denominator,
      disclosedOn: '2026-01-10',
      modifiedOn: null
    }))
  },
  versions: [
    {
      ...publication('index-old', '2025-06-01'),
      index: 'DEMO-CN',
      effectiveOn: '2025-06-15',
      through: '2026-01-04',
      denominator,
      complete: true,
      holdings: holdings(4)
    },
    {
      ...publication('index-new', '2025-12-20'),
      revision: 'v2',
      index: 'DEMO-CN',
      effectiveOn: '2026-01-05',
      through: '2026-06-30',
      denominator,
      complete: true,
      holdings: holdings(8)
    }
  ]
};
