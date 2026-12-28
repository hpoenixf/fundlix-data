import { decimalPattern, fundDay, fundIdentity, type FundIdentity } from './fund-observation.mts';
import { scaled } from './decimal.mts';
import { exact } from './input.mts';
import { check, label, publication, sameFund, type Publication } from './research-profile.mts';

// The first slice records annual fund charges, never account transaction fees or savings.
const feeTypes = ['management', 'custody', 'sales-service'] as const;
export type FundFeeType = (typeof feeTypes)[number];
export type FundFeeRate = Readonly<{
  unit: 'percent-per-year' | 'basis-points-per-year';
  value: string;
}>;
export type FundFeeNotice = Publication & Readonly<{
  noticeId: string;
  fund: FundIdentity;
  currency: string;
  feeType: FundFeeType;
  applicability: 'confirmed' | 'unknown';
  effectiveFrom: string;
  effectiveThrough: string | null;
  previousRate: FundFeeRate | null;
  rate: FundFeeRate | null;
  disclosedChange: 'reduced' | 'increased' | 'unchanged' | 'unknown';
  locator: string;
}>;
export type FundFeeNoticeQuery = Readonly<{
  fund: FundIdentity;
  currency: string;
  feeType: FundFeeType;
  on: string;
  knownBy: string;
}>;

function boundedLabel(value: unknown, max: number): value is string {
  return label(value) && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);
}
function feeRate(value: FundFeeRate | null) {
  if (value === null) return null;
  exact(value, ['unit', 'value']);
  const { unit, value: original } = value;
  check((unit === 'percent-per-year' || unit === 'basis-points-per-year') &&
    typeof original === 'string' && decimalPattern.test(original) &&
    scaled(original) <= scaled(unit === 'percent-per-year' ? '100' : '10000'));
  return { unit, value: original };
}
function feeType(value: unknown): value is FundFeeType {
  return feeTypes.some(t => t === value);
}
function normalize(row: FundFeeNotice): FundFeeNotice {
  exact(row, ['source', 'revision', 'disclosedOn', 'retrievedAt', 'noticeId', 'fund', 'currency', 'feeType',
    'applicability', 'effectiveFrom', 'effectiveThrough', 'previousRate', 'rate', 'disclosedChange', 'locator']);
  publication(row);
  const fund = fundIdentity(row.fund);
  check(boundedLabel(row.source, 250) && boundedLabel(row.revision, 128) && boundedLabel(row.locator, 250) &&
    typeof row.noticeId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(row.noticeId) && feeType(row.feeType) &&
    typeof row.currency === 'string' && /^[A-Z]{3}$/u.test(row.currency) &&
    (row.applicability === 'confirmed' || row.applicability === 'unknown') && fundDay(row.effectiveFrom) &&
    (row.effectiveThrough === null || (fundDay(row.effectiveThrough) && row.effectiveThrough >= row.effectiveFrom)) &&
    ['reduced', 'increased', 'unchanged', 'unknown'].includes(row.disclosedChange));
  const previousRate = feeRate(row.previousRate), rate = feeRate(row.rate);
  if (row.disclosedChange !== 'unknown') {
    check(previousRate && rate);
    // Reject contradictory declarations in the same reported unit. Never convert
    // between units or infer a declaration from two numbers.
    if (previousRate.unit === rate.unit) {
      const a = scaled(previousRate.value), b = scaled(rate.value);
      check(row.disclosedChange === (b < a ? 'reduced' : b > a ? 'increased' : 'unchanged'));
    }
  }
  return {
    source: row.source, revision: row.revision, disclosedOn: row.disclosedOn, retrievedAt: row.retrievedAt,
    noticeId: row.noticeId, fund, currency: row.currency, feeType: row.feeType, applicability: row.applicability,
    effectiveFrom: row.effectiveFrom, effectiveThrough: row.effectiveThrough,
    previousRate, rate, disclosedChange: row.disclosedChange, locator: row.locator
  };
}
const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function inWindow(row: FundFeeNotice, on: string) {
  return row.effectiveFrom <= on && (row.effectiveThrough === null || row.effectiveThrough >= on);
}

/**
 * Select explicitly supplied annual fee evidence for one exact share, fee type,
 * effective date and information cutoff. No price conversion or fee calculation.
 */
export function selectFundFeeNotice(raw: FundFeeNoticeQuery, rows: readonly FundFeeNotice[]) {
  exact(raw, ['fund', 'currency', 'feeType', 'on', 'knownBy']);
  const fund = fundIdentity(raw.fund);
  check(typeof raw.currency === 'string' && /^[A-Z]{3}$/u.test(raw.currency) && feeType(raw.feeType) && fundDay(raw.on) && fundDay(raw.knownBy) && raw.on <= raw.knownBy && Array.isArray(rows));
  const query = { fund, currency: raw.currency, feeType: raw.feeType, on: raw.on, knownBy: raw.knownBy };
  const byNotice = new Map<string, FundFeeNotice[]>();
  for (const input of rows) {
    const row = normalize(input);
    if (row.disclosedOn > query.knownBy) continue;
    const group = byNotice.get(row.noticeId) ?? [];
    group.push(row);
    byNotice.set(row.noticeId, group);
  }
  const matchesScope = (row: FundFeeNotice) => sameFund(row.fund, fund) && row.currency === query.currency && row.feeType === query.feeType;
  const history: FundFeeNotice[] = [], active: FundFeeNotice[] = [];
  let tied = false;
  for (const [, group] of [...byNotice].sort(([a], [b]) => lexical(a, b))) {
    if (!group.some(matchesScope)) continue;
    group.sort((a, b) => lexical(b.disclosedOn, a.disclosedOn) || lexical(a.revision, b.revision) ||
      lexical(JSON.stringify(a), JSON.stringify(b)));
    history.push(...group);
    // First select the latest known revision of each declaration, THEN evaluate
    // its scope and window. A correction that changes either must not resurrect v1.
    const latest = group.filter(row => row.disclosedOn === group[0].disclosedOn);
    const applicable = latest.filter(row => matchesScope(row) && inWindow(row, query.on));
    if (!applicable.length) continue;
    if (latest.length > 1) tied = true;
    active.push(...applicable);
  }
  const result = { schemaVersion: 'fundlix-fund-fee-notice@1' as const, query, history };
  if (tied) return { ...result, status: 'ambiguous', reason: 'conflicting-revisions', row: null } as const;
  if (active.some(row => row.applicability === 'unknown'))
    return { ...result, status: 'unresolved', reason: 'unknown-applicability', row: null } as const;
  if (active.length > 1) return { ...result, status: 'ambiguous', reason: 'overlapping-notices', row: null } as const;
  if (!active.length) return { ...result, status: 'missing', reason: 'no-applicable-notice', row: null } as const;
  if (active[0].rate === null) return { ...result, status: 'unresolved', reason: 'unknown-rate', row: null } as const;
  return { ...result, status: 'available', reason: null, row: active[0] } as const;
}
