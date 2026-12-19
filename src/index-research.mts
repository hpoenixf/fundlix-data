import { fundDay, fundIdentity, type FundIdentity } from './fund-observation.mts';
import {
  check,
  label,
  publication,
  rounded,
  sameFund,
  validateProfile,
  type FundProfile,
  type Publication
} from './research-profile.mts';
import type { readHiThinkHoldings } from './hithink-holdings.mts';

export type MonthEndPE = Publication & {
  index: '000300.SH';
  metric: 'PE-TTM';
  observedOn: string;
  aggregation: string | null;
  lossTreatment: string | null;
  value: number | null;
};
export type ValuationRequest = {
  knownBy: string;
  months?: number;
  calendar: Publication & { lastTradingDays: readonly string[] };
  observations: readonly MonthEndPE[];
};

export function rankCsi300PE({ knownBy, months = 60, calendar, observations }: ValuationRequest) {
  check(fundDay(knownBy) && Number.isInteger(months) && months >= 1 && months <= 60);
  publication(calendar);
  const last = new Map<string, string>();
  for (const day of calendar.lastTradingDays) {
    check(fundDay(day) && !last.has(day.slice(0, 7)));
    last.set(day.slice(0, 7), day);
  }
  const byDay = new Map<string, MonthEndPE[]>();
  for (const row of observations) {
    publication(row);
    check(row.index === '000300.SH' && row.metric === 'PE-TTM' && fundDay(row.observedOn));
    if (row.disclosedOn > knownBy || row.observedOn > knownBy) continue;
    check(row.disclosedOn >= row.observedOn);
    const rows = byDay.get(row.observedOn) ?? [];
    rows.push(row);
    byDay.set(row.observedOn, rows);
  }
  const anchor = new Date(knownBy.slice(0, 7) + '-01T00:00:00Z');
  check(anchor.getUTCFullYear() > 5);
  const window = Array.from({ length: months }, (_, i) => {
    const d = new Date(anchor);
    d.setUTCMonth(d.getUTCMonth() - months + i);
    const month = d.toISOString().slice(0, 7);
    const day = calendar.disclosedOn <= knownBy ? (last.get(month) ?? null) : null;
    const rows = day ? (byDay.get(day) ?? []) : [];
    const row = rows.length === 1 ? rows[0] : null;
    let reason: string | null = null;
    if (!day) reason = 'calendar-missing';
    else if (!rows.length) reason = 'month-end-missing';
    else if (!row) reason = 'ambiguous-month-end';
    else if (!label(row.aggregation) || !label(row.lossTreatment)) reason = 'unknown-method';
    else if (row.value === null || !Number.isFinite(row.value) || row.value <= 0)
      reason = 'invalid-pe';
    return { month, day, row, reason };
  });
  const current = window[months - 1];
  // When the current observation is absent, describe historical coverage only.
  const method = window
    .slice()
    .reverse()
    .find((x) => !x.reason)?.row;
  // A change followed by a return to the old method still starts a new series.
  let changed = false;
  const evidence = window
    .reverse()
    .map((item) => {
      const row = item.row;
      if (
        row &&
        method &&
        (row.aggregation !== method.aggregation || row.lossTreatment !== method.lossTreatment)
      )
        changed = true;
      if (!item.reason && changed) return { ...item, reason: 'method-changed' };
      return item;
    })
    .reverse();
  const usable = evidence.filter((x) => !x.reason);
  const value = current.reason === null ? current.row!.value : null;
  const count = value === null ? null : usable.filter((x) => x.row!.value! <= value).length;
  return {
    index: '000300.SH',
    metric: 'PE-TTM',
    knownBy,
    calendarSource: calendar.source,
    calendarRevision: calendar.revision,
    calendarDisclosedOn: calendar.disclosedOn,
    calendarRetrievedAt: calendar.retrievedAt,
    months,
    evidence,
    currentValue: value,
    validMonths: usable.length,
    completeFiveYears: usable.length === 60,
    currentIncluded: value !== null,
    method: 'inclusive-less-or-equal',
    countAtOrBelow: count,
    percentile: count === null ? null : rounded((count * 100) / usable.length)
  } as const;
}

type Position = Pick<
  Extract<
    Awaited<ReturnType<typeof readHiThinkHoldings>>,
    { status: 'available' }
  >['holdings'][number],
  'security' | 'weightPercent' | 'disclosedOn' | 'modifiedOn'
> & { name?: string; denominator: string | null };
export type PortfolioDisclosure = Publication & {
  fund: FundIdentity;
  currency: string;
  reportPeriodEnd: string;
  coverage: 'complete' | 'top-holdings' | 'reported-subset';
  holdings: readonly Position[];
};
export type IndexWeights = Publication & {
  index: string;
  effectiveOn: string;
  through: string;
  denominator: string;
  complete: boolean;
  holdings: readonly { security: string; name?: string; weightPercent: number }[];
};
export type WeightRequest = {
  profile: FundProfile;
  on: string;
  knownBy: string;
  portfolio: PortfolioDisclosure;
  versions: readonly IndexWeights[];
};

function weights(
  rows: readonly { security: string; weightPercent: number | null }[],
  complete: boolean
) {
  const ids = new Set<string>();
  let sum = 0;
  for (const { security, weightPercent: w } of rows) {
    check(
      label(security) && /^[A-Z0-9][A-Z0-9.-]*\.[A-Z]{2,6}$/.test(security) && !ids.has(security)
    );
    ids.add(security);
    check(w === null ? !complete : Number.isFinite(w) && w >= 0 && w <= 100);
    sum += w ?? 0;
  }
  check(sum <= 100.000001 && (!complete || Math.abs(sum - 100) <= 0.000001));
}

export function compareIndexWeights({ profile, on, knownBy, portfolio, versions }: WeightRequest) {
  const stop = (reason: string) => ({ status: 'incomparable', reason, rows: null }) as const;
  validateProfile(profile);
  publication(portfolio);
  fundIdentity(portfolio.fund);
  check(fundDay(on) && fundDay(knownBy) && on <= knownBy);
  if (
    !profile.trackingIndex ||
    !sameFund(profile.fund, portfolio.fund) ||
    profile.currency !== portfolio.currency
  )
    return stop('tracking-identity-mismatch');
  if (profile.effectiveOn > on || profile.inception > on || profile.disclosedOn > knownBy)
    return stop('profile-unavailable');
  if (portfolio.reportPeriodEnd !== on) return stop('period-mismatch');
  if (portfolio.disclosedOn > knownBy || portfolio.disclosedOn < on)
    return stop('disclosure-mismatch');
  check(['complete', 'top-holdings', 'reported-subset'].includes(portfolio.coverage));
  const complete = portfolio.coverage === 'complete';
  weights(portfolio.holdings, complete);
  const eligible = versions
    .filter((v) => {
      publication(v);
      check(fundDay(v.effectiveOn) && fundDay(v.through) && v.effectiveOn <= v.through);
      return v.index === profile.trackingIndex && v.disclosedOn <= knownBy && v.effectiveOn <= on;
    })
    .sort(
      (a, b) =>
        b.effectiveOn.localeCompare(a.effectiveOn) || b.disclosedOn.localeCompare(a.disclosedOn)
    );
  const index = eligible[0];
  if (!index || index.through < on) return stop('historical-index-missing');
  if (
    eligible[1]?.effectiveOn === index.effectiveOn &&
    eligible[1].disclosedOn === index.disclosedOn
  )
    return stop('ambiguous-index');
  if (!index.holdings.length || !portfolio.holdings.length) return stop('empty-holdings');
  check(typeof index.complete === 'boolean' && label(index.denominator));
  check(index.holdings.every((row) => row.weightPercent !== null));
  weights(index.holdings, index.complete);
  for (const row of portfolio.holdings) {
    if (
      !fundDay(row.disclosedOn) ||
      row.disclosedOn > knownBy ||
      row.disclosedOn < on ||
      (row.modifiedOn !== null &&
        (!fundDay(row.modifiedOn) || row.modifiedOn > knownBy || row.modifiedOn < on))
    )
      return stop('disclosure-mismatch');
    if (row.denominator !== index.denominator) return stop('denominator-mismatch');
  }
  const fundMap = new Map(portfolio.holdings.map((r) => [r.security, r]));
  const indexMap = new Map(index.holdings.map((r) => [r.security, r]));
  const rows = Array.from(new Set([...fundMap.keys(), ...indexMap.keys()]), (security) => {
    const f = fundMap.get(security),
      b = indexMap.get(security);
    const fundPercent = f ? f.weightPercent : complete ? 0 : null;
    const indexPercent = b ? b.weightPercent : index.complete ? 0 : null;
    return {
      security,
      fundPercent,
      indexPercent,
      differencePoints:
        fundPercent === null || indexPercent === null ? null : rounded(fundPercent - indexPercent)
    };
  });
  return {
    status: 'available',
    on,
    knownBy,
    profile,
    portfolio,
    index,
    rows,
    fullCoverage: complete && index.complete
  } as const;
}
