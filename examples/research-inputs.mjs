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
    currency: 'USD',
    originalCurrency: 'USD',
    alreadyConverted: false,
    hedgeDisclosure: 'unhedged'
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
export const year = { from: '2025-01-01', through: '2025-12-31', knownBy, profile };
export function record(day, value) {
  return { ...publication('daily'), observedOn: day, effectiveOn: day, value };
}
const nav = {
  ...record('2025-12-31', 102),
  metric: 'unit-nav',
  fund: profile.fund,
  unit: 'per-share',
  currency: 'CNY',
  includesIncome: false
};
export const fundRows = [
  { ...nav, ...record('2025-01-02', 100) },
  nav,
  { ...nav, ...record('2025-12-31', 103), revision: 'v2', disclosedOn: '2026-02-03' },
  { ...nav, metric: 'provider-adjusted', value: 105, adjustment: null, includesIncome: null },
  { ...nav, metric: 'cash-distribution', value: 3, exDate: '2025-12-31', unit: 'per-ten-shares' },
  { ...nav, ...record('2025-06-05', 2), metric: 'split', unit: 'ratio', direction: 'new-per-old' },
  {
    ...nav,
    ...record('2025-06-05', 0.5),
    metric: 'adjustment-factor',
    unit: 'ratio',
    direction: 'multiply-original',
    includesIncome: null
  }
];
// Synthetic listed share: its market price is not a price of the OTC share above.
export const listedProfile = {
  ...profile, fund: { market: 'SSE', code: '999990', shareClass: null },
  name: 'Synthetic listed ETF', parentId: 'demo-listed', listedAs: '999990.SH'
};
export const listedPrice = {
  ...record('2025-12-31', 101), metric: 'raw-price', fund: listedProfile.fund,
  unit: 'per-share', currency: 'CNY', includesIncome: false
};
export const levels = ['2025-01-02', '2025-12-30'].map((d, i) => ({
  ...record(d, 100 + i),
  id: 'DEMO-TR',
  basis: 'total-return',
  unit: 'points',
  currency: 'USD'
}));
export const fxQuery = {
  ...year,
  from: '2025-12-30',
  pair: 'USD/CNY',
  usage: 'reference',
  rateType: 'central-parity'
};
export const rates = [
  {
    ...record('2025-12-31', 702),
    baseUnits: 100,
    pair: 'USD/CNY',
    timeZone: 'Asia/Shanghai',
    fixing: '09:15',
    rateType: 'central-parity',
    usage: 'reference'
  }
];
export function session(day, status = 'open', market = 'SSE') {
  return {
    ...publication('calendar', '2024-11-01'),
    market,
    day,
    from: day,
    through: day,
    timeZone: market === 'SSE' ? 'Asia/Shanghai' : 'America/New_York',
    announcedAt: '2024-11-01T10:00:00Z',
    status,
    closeLocal:
      status === 'closed'
        ? null
        : status === 'early-close'
          ? '13:00'
          : market === 'SSE'
            ? '15:00'
            : '16:00'
  };
}
export const calendar = [
  session('2025-11-28'),
  session('2025-11-29', 'closed'),
  session('2025-11-30', 'closed'),
  session('2025-12-31'),
  session('2025-11-28', 'early-close', 'NYSE')
];
export const observations = ['2025-11-28', '2025-12-31'].map((observedOn, i) => ({
  ...publication('valuation'),
  observedOn,
  index: '000300.SH',
  metric: 'PE-TTM',
  aggregation: 'ratio-of-totals',
  lossTreatment: null,
  value: 10 + i
}));
export const files = [
  {
    ...publication('index', '2025-06-01'),
    index: profile.trackingIndex,
    effectiveOn: '2025-06-15',
    through: '2026-01-04',
    denominator: 'index',
    unit: 'percent',
    coverage: 'top-ten',
    holdings: [{ security: 'ABC.US', market: 'US', name: 'Demo', weight: 4 }]
  },
  {
    ...publication('index', '2025-12-20'),
    index: profile.trackingIndex,
    revision: 'v2',
    effectiveOn: '2026-01-05',
    through: '2026-06-30',
    denominator: 'index',
    unit: 'percent',
    coverage: 'unknown',
    holdings: [{ security: 'ABC.US', market: 'US', name: 'Renamed', weight: 8 }]
  }
];
export const table = {
  ...publication('table', '2026-01-09'),
  classification: 'demo-v1',
  table: 'Table 1',
  rowName: 'Total',
  note: null,
  region: 'CN'
};
export const cpi = ['year-on-year', 'month-on-month'].map((comparison, i) => ({
  ...table,
  category: 'all-items',
  baseYear: 2020,
  unit: 'percent',
  period: '2025-12',
  comparison,
  comparisonPeriod: i ? '2025-11' : '2024-12',
  value: i ? -0.2 : 0.6
}));
cpi.push({ ...cpi[0], revision: 'v2', disclosedOn: '2026-01-20', value: 0.5 });
export const spending = {
  ...table,
  level: 'country',
  year: 2025,
  scope: 'all',
  unit: 'CNY',
  basis: 'person',
  frequency: 'annual',
  category: 'total',
  householdSize: null,
  householdSizeSource: null,
  includesHousing: null,
  imputedRent: null,
  housingSource: null,
  value: 32000
};
export const wage = {
  ...table,
  level: 'country',
  year: 2025,
  unit: 'CNY',
  frequency: 'annual',
  industry: 'demo-industry',
  occupation: null,
  employer: 'urban-private',
  statistic: 'mean',
  tax: 'before',
  measure: 'wage',
  growthPercent: null,
  value: 80000,
  includesFreelance: false
};
export const windQuery = {
  windCode: '588200.SH',
  beginDate: '2026-06-01',
  endDate: '2026-06-03',
  currency: 'CNY',
  currencySource: 'synthetic:listing',
  retrievedAt: '2026-06-05T10:00:00.000Z'
};
export const wind = {
  schemaVersion: 'wind-fund-daily-close@1',
  windCode: windQuery.windCode,
  beginDate: windQuery.beginDate,
  endDate: windQuery.endDate,
  identityConfirmation: 'response-column',
  source: {
    provider: 'Wind',
    domain: 'fund_data',
    tool: 'get_fund_kline',
    period: '1d',
    priceField: 'MATCH',
    adjustment: 'unadjusted',
    suspended: 'excluded-by-request'
  },
  rows: [
    { date: '2026-06-01', close: 1.25 },
    { date: '2026-06-03', close: 1.35 }
  ]
};
