import { fundDay } from './fund-observation.mts';
import { check, label, type Publication } from './research-profile.mts';
import { vintage } from './disclosures.mts';

type TableRow = Publication & {
  table: string;
  rowName: string;
  note: string | null;
  classification: string;
};
function table(row: TableRow) {
  check(
    label(row.table) &&
      label(row.rowName) &&
      label(row.classification) &&
      (row.note === null || label(row.note))
  );
}
export type ChinaCpi = TableRow & {
  period: string;
  region: 'CN';
  category: 'all-items';
  unit: 'percent';
  baseYear: number;
  comparison: 'year-on-year' | 'month-on-month';
  comparisonPeriod: string;
  value: number | null;
};
export function readChinaCpi(period: string, knownBy: string, rows: readonly ChinaCpi[]) {
  check(fundDay(period + '-01'));
  const selected = rows.filter((r) => r.period === period);
  for (const r of selected) {
    table(r);
    check(
      r.region === 'CN' &&
        r.category === 'all-items' &&
        r.unit === 'percent' &&
        Number.isInteger(r.baseYear) &&
        (r.value === null || Number.isFinite(r.value)) &&
        r.disclosedOn.slice(0, 7) > period
    );
    check(['year-on-year', 'month-on-month'].includes(r.comparison));
    const d = new Date(period + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() - (r.comparison === 'year-on-year' ? 12 : 1));
    check(d.toISOString().slice(0, 7) === r.comparisonPeriod);
  }
  return {
    period,
    knownBy,
    yearOnYear: vintage(
      selected.filter((r) => r.comparison === 'year-on-year'),
      knownBy
    ),
    monthOnMonth: vintage(
      selected.filter((r) => r.comparison === 'month-on-month'),
      knownBy
    )
  };
}

type Region = { region: string; level: 'country' | 'region' | 'province' | 'city' };
type AnnualTable = TableRow & Region & { year: number; unit: 'CNY' | 'percent' };
export type Consumption = AnnualTable & {
  scope: 'all' | 'urban' | 'rural';
  frequency: 'annual' | 'monthly';
  basis: 'person' | 'household';
  householdSize: number | null;
  householdSizeSource: string | null;
  category:
    | 'total'
    | 'housing'
    | 'education-culture-recreation'
    | 'healthcare'
    | 'food'
    | 'clothing'
    | 'household-goods'
    | 'transport'
    | 'other';
  includesHousing: boolean | null;
  imputedRent: boolean | null;
  housingSource: string | null;
  value: number | null;
};
export type Wage = AnnualTable & {
  employer: 'urban-private' | 'urban-nonprivate' | 'above-designated-size';
  industry: string | null;
  occupation: string | null;
  statistic: 'mean' | 'median';
  tax: 'before' | 'after' | 'unknown';
  frequency: 'annual';
  measure: 'wage' | 'nominal-growth' | 'real-growth';
  growthPercent: number | null;
  value: number | null;
  includesFreelance: boolean | null;
};
function annual(r: AnnualTable) {
  table(r);
  check(
    Number.isInteger(r.year) &&
      r.year >= 1900 &&
      r.year <= Number(r.disclosedOn.slice(0, 4)) &&
      label(r.region) &&
      ['country', 'region', 'province', 'city'].includes(r.level)
  );
}
// These contracts represent observed calendar years, not forecasts or year-to-date totals.
function checkAnnualValue(r: AnnualTable, value: number | null) {
  if (value !== null) check(r.disclosedOn >= r.year + '-12-31');
}
export function readConsumption(
  query: Pick<
    Consumption,
    'year' | 'region' | 'level' | 'classification' | 'basis' | 'scope' | 'frequency'
  > & { knownBy: string },
  rows: readonly Consumption[]
) {
  const selected = rows.filter(
    (r) =>
      r.year === query.year &&
      r.region === query.region &&
      r.level === query.level &&
      r.classification === query.classification &&
      r.basis === query.basis &&
      r.scope === query.scope &&
      r.frequency === query.frequency
  );
  const categories = [
    'total',
    'housing',
    'education-culture-recreation',
    'healthcare',
    'food',
    'clothing',
    'household-goods',
    'transport',
    'other'
  ] as const;
  for (const r of selected) {
    annual(r);
    check(
      r.unit === 'CNY' &&
        categories.includes(r.category) &&
        ['all', 'rural', 'urban'].includes(r.scope) &&
        ['person', 'household'].includes(r.basis) &&
        ['annual', 'monthly'].includes(r.frequency)
    );
    check(r.value === null || (Number.isFinite(r.value) && r.value >= 0));
    if (r.frequency === 'annual') checkAnnualValue(r, r.value);
    check(
      r.householdSize === null ||
        (Number.isFinite(r.householdSize) && r.householdSize > 0 && label(r.householdSizeSource))
    );
    check([r.includesHousing, r.imputedRent].every((x) => x === null || typeof x === 'boolean'));
    if (r.includesHousing !== null || r.imputedRent !== null) check(label(r.housingSource));
  }
  return categories.map((category) => ({
    category,
    ...vintage(
      selected.filter((r) => r.category === category),
      query.knownBy
    )
  }));
}
export function readWage(
  query: Pick<
    Wage,
    | 'year'
    | 'region'
    | 'level'
    | 'classification'
    | 'industry'
    | 'occupation'
    | 'employer'
    | 'statistic'
    | 'tax'
    | 'measure'
  > & { knownBy: string },
  rows: readonly Wage[]
) {
  const selected = rows.filter(
    (r) =>
      r.year === query.year &&
      r.region === query.region &&
      r.level === query.level &&
      r.classification === query.classification &&
      r.employer === query.employer &&
      r.industry === query.industry &&
      r.occupation === query.occupation &&
      r.statistic === query.statistic &&
      r.tax === query.tax &&
      r.measure === query.measure
  );
  for (const r of selected) {
    annual(r);
    check(
      r.frequency === 'annual' &&
        ['urban-private', 'urban-nonprivate', 'above-designated-size'].includes(r.employer) &&
        ['mean', 'median'].includes(r.statistic) &&
        ['before', 'after', 'unknown'].includes(r.tax) &&
        ['wage', 'nominal-growth', 'real-growth'].includes(r.measure)
    );
    check(
      (r.industry === null || label(r.industry)) &&
        (r.occupation === null || label(r.occupation)) &&
        (r.includesFreelance === null || typeof r.includesFreelance === 'boolean')
    );
    check(
      r.measure === 'wage'
        ? r.unit === 'CNY' &&
            r.growthPercent === null &&
            (r.value === null || (Number.isFinite(r.value) && r.value >= 0))
        : r.unit === 'percent' &&
            r.value === null &&
            (r.growthPercent === null || Number.isFinite(r.growthPercent))
    );
    checkAnnualValue(r, r.value ?? r.growthPercent);
  }
  return vintage(selected, query.knownBy);
}
