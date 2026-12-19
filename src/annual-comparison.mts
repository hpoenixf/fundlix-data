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

type Level = { on: string; value: number };
type Series = Publication & { currency: string; start: Level | null; end: Level | null };
export type AnnualComparison = {
  year: number;
  knownBy: string;
  profile: FundProfile;
  // An explicit calendar attestation prevents an arbitrary December quote from
  // being treated as the last usable trading day of the year.
  boundaries: Publication & { priorYearEnd: string; yearEnd: string };
  fund: Series & { identity: FundIdentity } & (
      | { basis: 'adjusted-nav'; distributions?: never }
      | { basis: 'unit-nav'; distributions: readonly { on: string; perShare: number }[] }
    );
  benchmark: Series & {
    id: string;
    basis: 'price' | 'total-return' | 'net-total-return';
    hedged?: boolean | null;
    multiCurrency?: boolean;
  };
  fx?: SeriesFx;
};
export type SeriesFx = Publication & {
  quote: 'CNY-per-USD' | 'USD-per-CNY';
  rateType: string;
  timeZone: string;
  fixing: string;
  rule: string;
  start: Level | null;
  end: Level | null;
};

function validLevel(v: Level | null, day: string) {
  return v && v.on === day && Number.isFinite(v.value) && v.value > 0;
}
export function compareAnnualReturns(input: AnnualComparison) {
  const { year, knownBy, profile, fund, benchmark, fx, boundaries } = input;
  const stop = (reason: string) =>
    ({ status: 'incomparable', reason, differencePoints: null }) as const;
  check(Number.isInteger(year) && year >= 1001 && year <= 9999 && fundDay(knownBy));
  validateProfile(profile);
  fundIdentity(fund.identity);
  if (!sameFund(profile.fund, fund.identity) || profile.currency !== fund.currency)
    return stop('share-mismatch');
  if (profile.disclosedOn > knownBy) return stop('not-yet-disclosed');
  const contract = profile.benchmark;
  if (!contract || !contract.id || !contract.currency || !contract.basis)
    return stop('unknown-contract');
  if (contract.basis === 'composite') return stop('composite-contract');
  if (
    contract.id !== benchmark.id ||
    contract.basis !== benchmark.basis ||
    contract.currency !== benchmark.currency
  )
    return stop('contract-mismatch');
  const { priorYearEnd: start, yearEnd: end } = boundaries;
  if (
    !fundDay(start) ||
    !fundDay(end) ||
    !start.startsWith(year - 1 + '-12-') ||
    !end.startsWith(year + '-12-') ||
    knownBy < year + '-12-31'
  )
    return stop('incomplete-year');
  for (const item of [boundaries, fund, benchmark]) {
    publication(item);
    if (item.disclosedOn > knownBy) return stop('not-yet-disclosed');
  }
  if (profile.inception > start || profile.effectiveOn > start)
    return stop('profile-not-effective-at-start');
  for (const series of [fund, benchmark]) {
    if (!validLevel(series.start, start) || !validLevel(series.end, end))
      return stop('missing-or-misaligned-boundary');
    if (series.disclosedOn < end) return stop('invalid-publication-date');
  }

  let cash = 0;
  if (fund.basis === 'unit-nav') {
    if (!Array.isArray(fund.distributions)) return stop('unknown-distributions');
    for (const payment of fund.distributions) {
      if (
        !fundDay(payment.on) ||
        payment.on <= start ||
        payment.on > end ||
        !Number.isFinite(payment.perShare) ||
        payment.perShare < 0
      )
        return stop('invalid-distribution');
      cash += payment.perShare;
    }
  } else if (fund.basis !== 'adjusted-nav' || fund.distributions !== undefined)
    return stop('invalid-nav-basis');
  const fundReturn = (fund.end!.value + cash) / fund.start!.value - 1;
  const original = benchmark.end!.value / benchmark.start!.value - 1;
  let converted = original;
  let attribution = null;
  if (benchmark.currency !== fund.currency) {
    if (benchmark.currency !== 'USD' || fund.currency !== 'CNY' || !fx)
      return stop('currency-mismatch');
    if (benchmark.multiCurrency !== false) return stop('single-currency-unconfirmed');
    if (benchmark.hedged !== false || profile.fx?.hedged !== false)
      return stop('unhedged-status-unconfirmed');
    publication(fx);
    if (fx.disclosedOn > knownBy || fx.disclosedOn < end) return stop('fx-disclosure-mismatch');
    for (const key of ['rule', 'rateType', 'timeZone', 'fixing'] as const)
      if (!label(fx[key]) || fx[key] !== profile.fx[key]) return stop('fx-convention-mismatch');
    if (!validLevel(fx.start, start) || !validLevel(fx.end, end)) return stop('fx-date-mismatch');
    if (fx.quote !== 'CNY-per-USD' && fx.quote !== 'USD-per-CNY')
      return stop('fx-direction-unknown');
    const normalize = (v: number) => (fx.quote === 'CNY-per-USD' ? v : 1 / v);
    const opening = normalize(fx.start!.value),
      closing = normalize(fx.end!.value);
    const currency = closing / opening - 1;
    converted = original + currency + original * currency;
    attribution = {
      assetPercent: rounded(100 * original),
      fxPercent: rounded(100 * currency),
      interactionPoints: rounded(100 * original * currency),
      cnyPerUsd: [opening, closing].map(rounded),
      evidence: fx
    };
  }
  const difference = rounded((fundReturn - converted) * 100);
  return {
    schemaVersion: 'fundlix-annual-comparison@1',
    status: 'available',
    year,
    knownBy,
    profile,
    boundaries,
    fund,
    benchmark,
    currency: fund.currency,
    distributionTreatment:
      fund.basis === 'unit-nav' ? 'cash-held-without-reinvestment' : 'included-in-adjusted-nav',
    fundReturnPercent: rounded(fundReturn * 100),
    benchmarkReturnPercent: rounded(converted * 100),
    differencePoints: difference,
    attribution,
    unexplainedPoints: difference,
    conversion: attribution ? 'USD-to-CNY' : 'none'
  } as const;
}
