import { fundDay, fundIdentity, type FundIdentity } from './fund-observation.mts';
import {
  check,
  label,
  publication,
  sameFund,
  validateProfile,
  type FundProfile,
  type Publication
} from './research-profile.mts';

export function range(from: string, through: string, limit = 366) {
  check(fundDay(from) && fundDay(through));
  const n = (Date.parse(through) - Date.parse(from)) / 86400000 + 1;
  check(n >= 1 && n <= limit);
  return Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10)
  );
}
export function vintage<T extends Publication>(rows: readonly T[], knownBy: string) {
  check(fundDay(knownBy));
  const history = rows
    .filter((r) => {
      publication(r);
      return r.disclosedOn <= knownBy;
    })
    .sort((a, b) => b.disclosedOn.localeCompare(a.disclosedOn));
  const ambiguous = history.length > 1 && history[0].disclosedOn === history[1].disclosedOn;
  const row = ambiguous ? null : (history[0] ?? null);
  const missing =
    !row ||
    ('value' in row &&
      row.value === null &&
      !('growthPercent' in row && row.growthPercent != null));
  return {
    status: ambiguous ? 'ambiguous' : missing ? 'missing' : 'available',
    row,
    history
  } as const;
}
type Dated = Publication & { observedOn: string; effectiveOn: string; value: number | null };
type Window = { from: string; through: string; knownBy: string };
function timeline<T extends Dated>({ from, through, knownBy }: Window, rows: readonly T[]) {
  check(fundDay(knownBy) && through <= knownBy);
  const dates = range(from, through);
  const grouped = new Map<string, T[]>();
  for (const r of rows) {
    check(
      fundDay(r.observedOn) &&
        fundDay(r.effectiveOn) &&
        r.observedOn <= r.disclosedOn &&
        (r.value === null || Number.isFinite(r.value))
    );
    if (r.effectiveOn > knownBy || r.observedOn < from || r.observedOn > through) continue;
    const group = grouped.get(r.observedOn) ?? [];
    group.push(r);
    grouped.set(r.observedOn, group);
  }
  return dates.map((day) => {
    const result = vintage(grouped.get(day) ?? [], knownBy);
    return { day, ...result, status: result.row?.value === null ? 'missing' : result.status };
  });
}
export type FundRecord = Dated & {
  fund: FundIdentity;
  currency: string;
  unit: 'per-share' | 'per-ten-shares' | 'ratio';
  includesIncome: boolean | null;
} & (
    | { metric: 'unit-nav' | 'raw-price' }
    | { metric: 'provider-adjusted'; adjustment: string | null }
    | { metric: 'cash-distribution'; exDate: string }
    | { metric: 'split' | 'adjustment-factor'; direction: string | null }
  );
export type BenchmarkLevel = Dated & {
  id: string;
  basis: 'price' | 'total-return' | 'net-total-return';
  currency: string;
  unit: 'points';
};
export function readFundSeries(
  query: Window & { profile: FundProfile },
  fund: readonly FundRecord[],
  levels: readonly BenchmarkLevel[]
) {
  const p = query.profile;
  validateProfile(p);
  check(p.disclosedOn <= query.knownBy && p.effectiveOn <= query.from && p.inception <= query.from);
  const b = p.benchmark;
  const metrics = [
    'unit-nav',
    'raw-price',
    'provider-adjusted',
    'cash-distribution',
    'split',
    'adjustment-factor'
  ] as const;
  for (const r of fund) {
    check(
      sameFund(fundIdentity(r.fund), p.fund) &&
        metrics.includes(r.metric) &&
        label(r.currency) &&
        /^[A-Z]{3}$/.test(r.currency)
    );
    // A unit NAV belongs to the selected share denomination, not the trading
    // currency of a listing, a dividend payment or the contract benchmark.
    if (r.metric === 'unit-nav') check(r.currency === p.currency);
    // A target ETF is not a listing of its off-exchange feeder share.
    if (r.metric === 'raw-price' && p.fund.market === 'CN-OTC' && p.listedAs === null)
      check(r.value === null);
    check(r.includesIncome === null || typeof r.includesIncome === 'boolean');
    if (r.metric === 'cash-distribution') check(fundDay(r.exDate) && r.exDate === r.effectiveOn);
    if (r.metric === 'split' || r.metric === 'adjustment-factor')
      check(r.unit === 'ratio' && (r.direction === null || label(r.direction)));
    else check(r.unit === 'per-share' || r.unit === 'per-ten-shares');
    if (r.metric === 'provider-adjusted') check(r.adjustment === null || label(r.adjustment));
    check(r.value === null || r.value >= 0);
    // A missing or suspended traded price is a null observation, not zero.
    // Match the positive-close contract without changing NAV or cash values.
    if (r.metric === 'raw-price') check(r.value === null || r.value > 0);
  }
  const benchmarkAvailable = b?.id && b.basis && b.basis !== 'composite';
  for (const l of levels)
    check(
      benchmarkAvailable &&
        l.id === b.id &&
        l.basis === b.basis &&
        (b.currency === null || l.currency === b.currency) &&
        l.unit === 'points' &&
        label(l.currency) &&
        /^[A-Z]{3}$/.test(l.currency)
    );
  const series = metrics.map((metric) => ({
    metric,
    days: timeline(
      query,
      fund.filter((r) => r.metric === metric)
    )
  }));
  return {
    profile: p,
    series,
    benchmark: benchmarkAvailable ? timeline(query, levels) : null,
    contractStatus: benchmarkAvailable
      ? 'single'
      : b?.basis === 'composite'
        ? 'components-only'
        : 'unknown'
  } as const;
}
export type FxRecord = Dated & {
  pair: 'USD/CNY' | 'CNY/USD';
  baseUnits: 1 | 100;
  rateType: string;
  timeZone: string;
  fixing: string;
  usage: 'reference' | 'fund-conversion' | 'unknown';
};
export function readFxSeries(
  query: Window & {
    profile: FundProfile;
    pair: FxRecord['pair'];
    rateType: string;
    usage: FxRecord['usage'];
  },
  rows: readonly FxRecord[]
) {
  const p = query.profile;
  validateProfile(p);
  check(p.disclosedOn <= query.knownBy && p.effectiveOn <= query.from && p.inception <= query.from);
  check(
    ['USD/CNY', 'CNY/USD'].includes(query.pair) &&
      label(query.rateType) &&
      ['reference', 'fund-conversion', 'unknown'].includes(query.usage)
  );
  const chosen = rows.filter(
    (r) => r.pair === query.pair && r.rateType === query.rateType && r.usage === query.usage
  );
  for (const r of chosen)
    check(
      (r.baseUnits === 1 || r.baseUnits === 100) &&
        label(r.timeZone) &&
        label(r.fixing) &&
        (r.value === null || r.value > 0)
    );
  const days = timeline(query, chosen);
  // Use the same exact label as the row selector; missing rules and aliases
  // do not establish that the underlying economic rates differ.
  const required = p.fx?.rateType;
  if (query.usage === 'fund-conversion' && required != null && required !== query.rateType) {
    for (const day of days) {
      if (day.status !== 'available') continue;
      day.status = 'missing';
      day.row = null; // Preserve the unmodified, as-of source history.
    }
  }
  const b = p.benchmark;
  return {
    profile: p,
    originalCurrency: b?.originalCurrency ?? null,
    disclosedCurrency: b?.currency ?? null,
    alreadyConverted: b?.alreadyConverted ?? null,
    hedgeDisclosure: b?.hedgeDisclosure ?? null,
    days
  };
}
