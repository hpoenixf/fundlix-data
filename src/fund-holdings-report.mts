import { decimalPattern, fundDay, fundIdentity, type FundIdentity } from './fund-observation.mts';
import { scaled } from './decimal.mts';
import { exact } from './input.mts';
import { check, label, publication, sameFund, type Publication } from './research-profile.mts';
import { vintage } from './disclosures.mts';

const assets = ['stock', 'bond', 'fund'] as const;
export type FundHoldingAsset = (typeof assets)[number];
export type FundHoldingScope = FundHoldingAsset | 'all-securities';
export type FundHoldingRecord = Readonly<{
  asset: FundHoldingAsset;
  market: string;
  security: string;
  name: string | null;
  weight: string | null;
  locator: string;
}>;
export type FundHoldingsReport = Publication & Readonly<{
  reportId: string;
  fund: FundIdentity;
  currency: string;
  scopeEvidence: 'confirmed' | 'unknown';
  reportPeriodEnd: string;
  assetScope: FundHoldingScope;
  coverage: 'top-holdings' | 'reported-subset' | 'complete' | 'unknown';
  denominator: string | null;
  unit: 'percent' | 'fraction' | null;
  locator: string;
  holdings: readonly FundHoldingRecord[];
}>;
export type FundHoldingsReportQuery = Readonly<{
  fund: FundIdentity;
  currency: string;
  reportPeriodEnd: string;
  knownBy: string;
  assetScope: FundHoldingScope;
}>;
const MAX_REPORTS = 64;
const MAX_HOLDINGS = 4096;
const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function boundedLabel(value: unknown, max: number): value is string {
  return label(value) && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);
}
function assetScope(value: unknown): value is FundHoldingScope {
  return value === 'all-securities' || assets.some(asset => asset === value);
}
function normalizeReport(input: FundHoldingsReport, remainingHoldings: number): FundHoldingsReport {
  exact(input, ['source', 'revision', 'disclosedOn', 'retrievedAt', 'reportId', 'fund', 'currency',
    'scopeEvidence', 'reportPeriodEnd', 'assetScope', 'coverage', 'denominator', 'unit', 'locator', 'holdings']);
  publication(input);
  const fund = fundIdentity(input.fund);
  // Manager PDF URLs can exceed 250 characters; keep the actual public locator.
  check(boundedLabel(input.source, 1024) && boundedLabel(input.revision, 128) && boundedLabel(input.locator, 250) &&
    typeof input.reportId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(input.reportId) &&
    typeof input.currency === 'string' && /^[A-Z]{3}$/u.test(input.currency) &&
    (input.scopeEvidence === 'confirmed' || input.scopeEvidence === 'unknown') &&
    fundDay(input.reportPeriodEnd) && input.reportPeriodEnd <= input.disclosedOn && assetScope(input.assetScope) &&
    ['top-holdings', 'reported-subset', 'complete', 'unknown'].includes(input.coverage) &&
    (input.denominator === null || boundedLabel(input.denominator, 250)) &&
    (input.unit === null || input.unit === 'percent' || input.unit === 'fraction') &&
    Array.isArray(input.holdings) && input.holdings.length <= remainingHoldings);
  const seen = new Set<string>(), holdings: FundHoldingRecord[] = [];
  for (const row of input.holdings) {
    exact(row, ['asset', 'market', 'security', 'name', 'weight', 'locator']);
    check(assets.some(asset => asset === row.asset) && (input.assetScope === 'all-securities' || row.asset === input.assetScope) &&
      typeof row.market === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(row.market) &&
      typeof row.security === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u.test(row.security) &&
      row.security.endsWith('.' + row.market) && row.security.length > row.market.length + 1 && !seen.has(row.security) &&
      (row.name === null || boundedLabel(row.name, 250)) && boundedLabel(row.locator, 250) &&
      (row.weight === null || (typeof row.weight === 'string' && decimalPattern.test(row.weight))));
    if (row.weight !== null && input.unit !== null)
      check(scaled(row.weight) <= scaled(input.unit === 'percent' ? '100' : '1'));
    seen.add(row.security);
    holdings.push({ asset: row.asset, market: row.market, security: row.security, name: row.name,
      weight: row.weight, locator: row.locator });
  }
  return { source: input.source, revision: input.revision, disclosedOn: input.disclosedOn,
    retrievedAt: input.retrievedAt, reportId: input.reportId, fund, currency: input.currency,
    scopeEvidence: input.scopeEvidence, reportPeriodEnd: input.reportPeriodEnd, assetScope: input.assetScope,
    coverage: input.coverage, denominator: input.denominator, unit: input.unit, locator: input.locator, holdings };
}

/**
 * Select one whole, explicitly supplied holdings table for an exact fund share,
 * denomination, period and asset scope at a date-only cutoff. No provider call,
 * scope inference, normalization to 100%, overlap or portfolio calculation.
 */
export function selectFundHoldingsReport(raw: FundHoldingsReportQuery, rows: readonly FundHoldingsReport[]) {
  exact(raw, ['fund', 'currency', 'reportPeriodEnd', 'knownBy', 'assetScope']);
  const fund = fundIdentity(raw.fund);
  check(typeof raw.currency === 'string' && /^[A-Z]{3}$/u.test(raw.currency) && fundDay(raw.reportPeriodEnd) &&
    fundDay(raw.knownBy) && raw.reportPeriodEnd <= raw.knownBy && assetScope(raw.assetScope) &&
    Array.isArray(rows) && rows.length <= MAX_REPORTS);
  const query = { fund, currency: raw.currency, reportPeriodEnd: raw.reportPeriodEnd, knownBy: raw.knownBy, assetScope: raw.assetScope };
  const byReport = new Map<string, FundHoldingsReport[]>();
  let remaining = MAX_HOLDINGS;
  for (const input of rows) {
    const row = normalizeReport(input, remaining);
    remaining -= row.holdings.length;
    if (row.disclosedOn > query.knownBy) continue;
    const group = byReport.get(row.reportId) ?? [];
    group.push(row);
    byReport.set(row.reportId, group);
  }
  const matchesScope = (row: FundHoldingsReport) => sameFund(row.fund, fund) && row.currency === query.currency &&
    row.reportPeriodEnd === query.reportPeriodEnd && row.assetScope === query.assetScope;
  const history: FundHoldingsReport[] = [], active: FundHoldingsReport[] = [];
  let tied = false;
  for (const [, group] of [...byReport].sort(([a], [b]) => lexical(a, b))) {
    if (!group.some(matchesScope)) continue;
    group.sort((a, b) => lexical(a.revision, b.revision) || lexical(JSON.stringify(a), JSON.stringify(b)));
    // Reuse the existing as-of revision reader. Select the whole report before
    // evaluating its corrected scope so that an earlier version cannot revive.
    const selected = vintage(group, query.knownBy);
    history.push(...selected.history);
    const latest = selected.history.filter(row => row.disclosedOn === selected.history[0].disclosedOn);
    if (selected.status === 'ambiguous') {
      if (latest.some(matchesScope)) tied = true;
    } else if (selected.row && matchesScope(selected.row)) active.push(selected.row);
  }
  const result = { schemaVersion: 'fundlix-fund-holdings-report@1' as const, query, history };
  if (tied) return { ...result, status: 'ambiguous', reason: 'conflicting-revisions', row: null } as const;
  if (active.some(row => row.scopeEvidence === 'unknown'))
    return { ...result, status: 'unresolved', reason: 'unknown-share-scope', row: null } as const;
  if (active.length > 1) return { ...result, status: 'ambiguous', reason: 'multiple-reports', row: null } as const;
  if (!active.length) return { ...result, status: 'missing', reason: 'no-applicable-report', row: null } as const;
  return { ...result, status: 'available', reason: null, row: active[0] } as const;
}
