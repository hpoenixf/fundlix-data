import {
  fundDay,
  fundObservation,
  observationMethodUnspecified,
  selectFundObservation,
  type FundIdentity,
  type FundObservation
} from './fund-observation.mts';
import { readFundSeries, type BenchmarkLevel, type FundRecord } from './disclosures.mts';
import { check, publication, sameFund, type FundProfile } from './research-profile.mts';

/** Original records from either existing reader; never infer a definition from a numeric value. */
export type FundColumn =
  | { kind: 'observation'; row: FundObservation }
  | { kind: 'fund-record'; profile: FundProfile; row: FundRecord }
  | { kind: 'benchmark'; profile: FundProfile; row: BenchmarkLevel };

const definitions = {
  'unit-nav': [
    'Per-share NAV, not a reinvested total-return series.',
    'Do not substitute the traded closing price.'
  ],
  'cumulative-nav': [
    'Provider cumulative NAV, methodology not specified by the observation contract.',
    'Do not equate cumulative NAV with reinvested distributions.'
  ],
  'adjusted-nav': [
    'Provider adjusted NAV, adjustment and income method not specified by the observation contract.',
    'Do not infer reinvestment from the word adjusted.'
  ],
  close: ['Unadjusted traded closing price.', 'Market price is not NAV.'],
  'raw-price': ['Raw traded price (not necessarily a final close).', 'Market price is not NAV.'],
  'provider-adjusted': [
    'Provider-adjusted series with its disclosed adjustment and income fields.',
    'Do not infer a missing adjustment or income method.'
  ],
  'cash-distribution': [
    'Cash distribution at the reported ex-date and scale.',
    'Do not add this to a series that already includes it.'
  ],
  benchmark: [
    'Named benchmark level in its recorded return basis and currency.',
    'Index points are not fund NAV or a fund return.'
  ],
  'holding-weight': [
    'Weight as a percent of fund net assets.',
    'A security identity is needed to compare weights.'
  ],
  split: ['Disclosed split ratio.', 'Do not compare a ratio with a price.'],
  'adjustment-factor': [
    'Disclosed adjustment factor.',
    'Do not treat a factor as a price or a return.'
  ]
} as const;

type Measure = keyof typeof definitions;
export const fundColumnBasisVersion = 'fundlix-fund-column-basis@1' as const;

// Shared by the SDK explanation and existing MCP discovery, not a new reader.
export function fundMetricDefinition(metric: Measure) {
  const [meaning, caution] = definitions[metric];
  return { meaning, caution };
}
type ColumnDescription = {
  contract: FundColumn['kind'];
  metric: Measure;
  fund: FundIdentity | null;
  benchmarkId: string | null;
  observedOn: string;
  effectiveOn: string | null;
  disclosedOn: string | null;
  retrievedAt: string;
  currency: string | null;
  unit: string;
  basis: string | null;
  includesIncome: boolean | null;
  source: FundObservation['source'] | string;
  revision: string | null;
  status: string;
  reason: string | null;
  value: string | number | null;
};

function describe(input: FundColumn, knownBy: string) {
  check(
    input && fundDay(knownBy) && fundDay(input.row?.observedOn) && input.row.observedOn <= knownBy
  );
  let result: ColumnDescription;
  if (input.kind === 'observation') {
    const row = fundObservation(input.row);
    const selected = selectFundObservation(
      {
        fund: row.fund,
        metric: row.metric,
        on: row.observedOn,
        knownBy
      },
      [row]
    );
    result = {
      contract: input.kind,
      metric: row.metric,
      fund: row.fund,
      benchmarkId: null,
      observedOn: row.observedOn,
      effectiveOn: null,
      disclosedOn: row.disclosedOn,
      retrievedAt: row.retrievedAt,
      currency: row.currency,
      unit: row.unit,
      basis: row.basis,
      includesIncome: null,
      source: row.source,
      revision: null,
      status: selected.status,
      reason: selected.reason,
      value: selected.observation?.value ?? null
    };
  } else {
    check(input.kind === 'fund-record' || input.kind === 'benchmark');
    const row = input.row;
    // This projection retains provenance even for a withheld record. Validate it
    // independently before the series reader filters out future effective days.
    publication(row);
    const query = {
      profile: input.profile,
      from: row.observedOn,
      through: row.observedOn,
      knownBy
    };
    // Reuse the original profile/record/cutoff validators and exact-date selection.
    // This inspects the supplied version, not a new latest-version search.
    const series =
      input.kind === 'fund-record'
        ? readFundSeries(query, [input.row], [])
        : readFundSeries(query, [], [input.row]);
    const selected =
      input.kind === 'fund-record'
        ? series.series.find(({ metric }) => metric === input.row.metric)?.days[0]
        : series.benchmark?.[0];
    check(selected);
    const reason =
      row.disclosedOn > knownBy
        ? 'publication-after-cutoff'
        : row.effectiveOn > knownBy
          ? 'effective-after-cutoff'
          : selected.status === 'available'
            ? null
            : 'missing-value';
    result = {
      contract: input.kind,
      metric: input.kind === 'fund-record' ? input.row.metric : 'benchmark',
      fund: input.kind === 'fund-record' ? input.row.fund : null,
      benchmarkId: input.kind === 'benchmark' ? input.row.id : null,
      observedOn: row.observedOn,
      effectiveOn: row.effectiveOn,
      disclosedOn: row.disclosedOn,
      retrievedAt: row.retrievedAt,
      currency: row.currency,
      unit: row.unit,
      basis:
        input.kind === 'benchmark'
          ? input.row.basis
          : input.row.metric === 'provider-adjusted'
            ? input.row.adjustment
            : input.row.metric,
      includesIncome:
        input.kind === 'benchmark' ? input.row.basis !== 'price' : input.row.includesIncome,
      source: row.source,
      revision: row.revision,
      status: selected.status,
      reason,
      value: selected.status === 'available' ? (selected.row?.value ?? null) : null
    };
  }
  return { ...result, ...fundMetricDefinition(result.metric) };
}

function unknownBasis(column: ColumnDescription) {
  return (
    observationMethodUnspecified(column.metric) ||
    (column.metric === 'provider-adjusted' && column.basis === null) ||
    (column.contract === 'fund-record' &&
      column.metric !== 'cash-distribution' &&
      column.includesIncome === null) ||
    column.metric === 'holding-weight' ||
    column.metric === 'split' ||
    column.metric === 'adjustment-factor' ||
    (typeof column.source !== 'string' && column.source.identityEvidence === 'request-only')
  );
}

function measurementMismatches(a: ColumnDescription, b: ColumnDescription, sameDay: boolean) {
  const mismatches: string[] = [];
  if (a.fund && b.fund && !sameFund(a.fund, b.fund)) mismatches.push('different-fund-share');
  if (a.metric !== b.metric) mismatches.push('different-metric');
  if (a.contract !== b.contract) mismatches.push('different-contract');
  if (a.benchmarkId !== b.benchmarkId) mismatches.push('different-benchmark');
  if (sameDay && a.observedOn !== b.observedOn) mismatches.push('different-observation-day');
  if (sameDay && a.effectiveOn !== b.effectiveOn && a.effectiveOn !== null && b.effectiveOn !== null)
    mismatches.push('different-effective-day');
  if (
    typeof a.source !== 'string' &&
    typeof b.source !== 'string' &&
    (a.source.identityEvidence === 'synthetic') !== (b.source.identityEvidence === 'synthetic')
  )
    mismatches.push('different-evidence-kind');
  if (a.currency !== b.currency) mismatches.push('different-currency');
  if (a.unit !== b.unit) mismatches.push('different-unit');
  if (a.basis !== null && b.basis !== null && a.basis !== b.basis)
    mismatches.push('different-basis');
  if (
    a.includesIncome !== null &&
    b.includesIncome !== null &&
    a.includesIncome !== b.includesIncome
  )
    mismatches.push('different-income-treatment');

  return mismatches;
}

/**
 * Explain whether two supplied dated columns have a directly comparable measurement basis.
 * No difference, return, conversion, independent-source claim, or later-version backfill.
 */
export function compareFundColumnBasis(left: FundColumn, right: FundColumn, knownBy: string) {
  const a = describe(left, knownBy),
    b = describe(right, knownBy);
  const mismatches = measurementMismatches(a, b, true);
  const gaps: string[] = [];
  for (const [side, column] of [
    ['left', a],
    ['right', b]
  ] as const) {
    if (column.value === null) gaps.push(side + ':' + (column.reason ?? column.status));
    else if (unknownBasis(column)) gaps.push(side + ':basis-unverified');
  }
  // This warning never claims the supplied cash actually belongs in a return
  // calculation. It only identifies why adding it to an income-included column is unsafe.
  const cash = a.metric === 'cash-distribution' ? a : b.metric === 'cash-distribution' ? b : null;
  const other = cash === a ? b : a;
  const cashTreatment =
    cash &&
    cash.fund &&
    other.fund &&
    sameFund(cash.fund, other.fund) &&
    cash.value !== null &&
    other.value !== null &&
    [
      'unit-nav',
      'cumulative-nav',
      'adjusted-nav',
      'close',
      'raw-price',
      'provider-adjusted'
    ].includes(other.metric)
      ? other.includesIncome === true
        ? 'do-not-add-income-already-included'
        : other.includesIncome === null
          ? 'income-treatment-unknown'
          : 'not-a-return-calculation'
      : null;
  return {
    schemaVersion: fundColumnBasisVersion,
    knownBy,
    status: mismatches.length
      ? 'incomparable'
      : a.value === null || b.value === null
        ? 'incomplete'
        : gaps.length
          ? 'unverified'
          : 'comparable',
    reasons: [...mismatches, ...gaps],
    cashTreatment,
    left: a,
    right: b
  } as const;
}

/** Only level measurements of the selected fund share, not cash events or ratios. */
export type FundIntervalMetric = 'unit-nav' | 'raw-price' | 'provider-adjusted';
export type FundIntervalQuery = {
  profile: FundProfile;
  metric: FundIntervalMetric;
  from: string;
  through: string;
  knownBy: string;
};

/**
 * Select two exact cutoff-eligible endpoints through the existing versioned reader.
 * This establishes only the measurement basis of the two columns, never the
 * completeness of the intervening period, a total-return calculation or independent evidence.
 */
export function compareFundIntervalBasis(query: FundIntervalQuery, rows: readonly FundRecord[]) {
  check(query && fundDay(query.from) && fundDay(query.through) && query.from < query.through &&
    (query.metric === 'unit-nav' || query.metric === 'raw-price' || query.metric === 'provider-adjusted') &&
    Array.isArray(rows));
  for (const row of rows) check(row?.metric === query.metric);
  // One explicitly chosen share/profile and metric per input, no fallback to another series.
  const selected = readFundSeries(query, rows, []);
  const series = selected.series.find(s => s.metric === query.metric);
  check(series);
  const days = series.days;
  function endpoint(day: (typeof days)[number]) {
    const column = day.row
      ? describe({ kind: 'fund-record', profile: selected.profile, row: day.row }, query.knownBy)
      : null;
    return { on: day.day, status: day.status, column };
  }
  const start = endpoint(days[0]);
  const end = endpoint(days[days.length - 1]);
  const a = start.column, b = end.column;
  const mismatches = a && b ? measurementMismatches(a, b, false) : [];
  const gaps: string[] = [];
  const incomplete = a?.value == null || b?.value == null;
  for (const [side, point] of [['start', start], ['end', end]] as const) {
    const column = point.column;
    if (column?.value == null) gaps.push(side + ':' + (column?.reason ?? point.status));
    else if (unknownBasis(column)) gaps.push(side + ':basis-unverified');
  }
  return {
    schemaVersion: 'fundlix-fund-interval-basis@1' as const,
    fund: selected.profile.fund,
    metric: query.metric,
    from: query.from,
    through: query.through,
    knownBy: query.knownBy,
    status: incomplete ? 'incomplete' : mismatches.length ? 'incomparable' : gaps.length ? 'unverified' : 'comparable',
    reasons: [...mismatches, ...gaps],
    start,
    end
  } as const;
}
