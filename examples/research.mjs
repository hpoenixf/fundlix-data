import { readFileSync } from 'node:fs';
import {
  compareFundColumnBasis,
  compareFundIntervalBasis,
  selectFundFeeNotice,
  selectFundHoldingsReport,
  selectFundObservation,
  selectFundProfile,
  readFundSeries,
  readFxSeries,
  readCsi300PE,
  readIndexWeights,
  readMarketCalendar,
  readChinaCpi,
  readConsumption,
  readWage,
  mapWindCloses,
  readNavDisclosures
} from '@fundlix/data';
import {
  profile,
  sibling,
  knownBy,
  year,
  fundRows,
  listedProfile,
  listedPrice,
  levels,
  fxQuery,
  rates,
  calendar,
  observations,
  files,
  cpi,
  spending,
  wage,
  windQuery,
  wind,
  publication
} from './research-inputs.mjs';
if (process.argv[2] === '--basis-input') {
  const sample = JSON.parse(readFileSync(new URL('./fund-observations.v1.json', import.meta.url)));
  const row = sample.observations[0];
  console.log(JSON.stringify({
    schemaVersion: 'fundlix-fund-column-basis-input@1',
    knownBy: '2028-03-01',
    left: { kind: 'observation', row },
    right: { kind: 'observation', row: { ...row, value: '1.2346', source: { ...row.source, reference: 'synthetic:other-nav' } } }
  }, null, 2));
} else if (process.argv[2] === '--holdings-report') {
  const report = {
    ...publication('holdings-report', '2026-01-15'), reportId: 'synthetic-stock-table',
    fund: profile.fund, currency: profile.currency, scopeEvidence: 'confirmed', reportPeriodEnd: '2025-12-31',
    assetScope: 'stock', coverage: 'reported-subset', denominator: null, unit: 'percent',
    locator: 'synthetic p. 5, section 5.3', holdings: [
      { asset: 'stock', market: 'NYSE', security: 'EXAMPLE.NYSE', name: 'Synthetic equity', weight: '4.0000', locator: 'synthetic row 1' },
      { asset: 'stock', market: 'NASDAQ', security: 'EXAMPLE.NASDAQ', name: null, weight: null, locator: 'synthetic row 2' }
    ]
  };
  const corrected = { ...report, ...publication('holdings-correction', '2026-02-10'), revision: 'v2',
    locator: 'synthetic p. 1, correction', holdings: [{ ...report.holdings[0], weight: '5.0000' }] };
  const rows = [report, corrected];
  const query = { fund: profile.fund, currency: profile.currency, reportPeriodEnd: '2025-12-31', knownBy: '2026-02-01', assetScope: 'stock' };
  console.log(JSON.stringify({
    synthetic: true,
    original: selectFundHoldingsReport(query, rows),
    corrected: selectFundHoldingsReport({ ...query, knownBy: '2026-02-10' }, rows),
    otherShare: selectFundHoldingsReport({ ...query, fund: sibling.fund }, rows)
  }, null, 2));
} else if (process.argv[2] === '--fees') {
  const rate = value => ({ unit: 'percent-per-year', value });
  const notice = {
    ...publication('fee-notice', '2026-01-15'), noticeId: 'synthetic-c-fee-change', fund: sibling.fund, currency: sibling.currency,
    feeType: 'management', applicability: 'confirmed', effectiveFrom: '2026-02-01',
    effectiveThrough: null, previousRate: rate('0.5000'), rate: rate('0.4000'),
    disclosedChange: 'reduced', locator: 'synthetic p. 4, clause 3.1'
  };
  const corrected = { ...notice, ...publication('fee-correction', '2026-02-10'),
    revision: 'v2', rate: rate('0.4500'), locator: 'synthetic p. 1, correction' };
  const rows = [notice, corrected];
  const query = { fund: sibling.fund, currency: sibling.currency, feeType: 'management', on: '2026-02-01', knownBy: '2026-02-01' };
  console.log(JSON.stringify({
    synthetic: true,
    beforeEffective: selectFundFeeNotice({ ...query, on: '2026-01-31' }, rows),
    original: selectFundFeeNotice(query, rows),
    corrected: selectFundFeeNotice({ ...query, knownBy: '2026-02-10' }, rows),
    otherShare: selectFundFeeNotice({ ...query, fund: profile.fund }, rows)
  }, null, 2));
} else if (process.argv[2] === '--interval') {
  const query = { ...year, from: '2025-01-02', metric: 'unit-nav' };
  const nav = fundRows.filter(r => r.metric === query.metric);
  console.log(JSON.stringify({
    synthetic: true,
    endpoints: compareFundIntervalBasis(query, nav),
    missingEnd: compareFundIntervalBasis(query, nav.filter(r => r.observedOn !== query.through))
  }, null, 2));
} else if (process.argv[2] === '--columns') {
  const sample = JSON.parse(readFileSync(new URL('./fund-observations.v1.json', import.meta.url)));
  const nav = sample.observations[0];
  const close = sample.observations[1];
  const cutoff = '2028-03-01';
  const observation = (row) => ({ kind: 'observation', row });
  const record = (row, selectedProfile = profile) => ({
    kind: 'fund-record',
    profile: selectedProfile,
    row
  });
  const unit = fundRows.find(
    (r) => r.metric === 'unit-nav' && r.observedOn === year.through && r.revision === 'v1'
  );
  const correction = fundRows.find((r) => r.metric === 'unit-nav' && r.revision === 'v2');
  const adjusted = fundRows.find((r) => r.metric === 'provider-adjusted');
  const cash = fundRows.find((r) => r.metric === 'cash-distribution');
  // This extra input declares an illustrative method, not a real provider methodology.
  const incomeIncluded = {
    ...adjusted,
    adjustment: 'synthetic-reinvest-ex-date',
    includesIncome: true
  };
  const inspect = (a, b) => compareFundColumnBasis(a, b, knownBy);
  console.log(
    JSON.stringify(
      {
        synthetic: true,
        sameBasis: inspect(record(unit), record(unit)),
        differentShare: inspect(record(unit), record({ ...unit, fund: sibling.fund }, sibling)),
        navAndPrice: compareFundColumnBasis(observation(nav), observation(close), cutoff),
        unreportedNavMetrics: ['cumulative-nav', 'adjusted-nav'].map((metric) =>
          selectFundObservation({ ...sample.query, metric, knownBy: cutoff }, sample.observations)
        ),
        unknownAdjustment: inspect(record(adjusted), record(adjusted)),
        laterRevision: inspect(record(unit), record(correction)),
        cashAndIncomeIncluded: inspect(record(incomeIncluded), record(cash)),
        benchmark: inspect(record(unit), { kind: 'benchmark', profile, row: levels[1] })
      },
      null,
      2
    )
  );
} else {
  const shares = [profile, sibling].map(({ fund, currency }) =>
    selectFundProfile({ fund, currency, on: year.through, knownBy }, [profile, sibling])
  );
  const raw = readFundSeries(year, fundRows, levels);
  const period = { from: '2025-11-28', through: '2025-11-30', knownAt: '2026-02-01T00:00:00Z' };
  const disclosures = [profile.fund, { market: 'SSE', code: '999990', shareClass: null }].map(
    (fund, i) => {
      const publishedAt = i ? '2025-11-28T12:00:00Z' : '2025-12-01T03:00:00Z';
      return readNavDisclosures({ ...period, fund }, [
        {
          ...publication('manager', publishedAt.slice(0, 10)),
          publishedAt,
          fund,
          valuationDay: period.from,
          rule: i ? 'same evening' : null
        }
      ]);
    }
  );
  console.log(
    JSON.stringify(
      {
        synthetic: true,
        shares,
        series: raw.series.map(({ metric, days }) => ({
          metric,
          records: days.filter((d) => d.history.length),
          gaps: days.filter((d) => !d.row).length
        })),
        listedMarketPrice: readFundSeries({ ...year, profile: listedProfile }, [listedPrice], [])
          .series.find(({ metric }) => metric === 'raw-price')
          .days.at(-1).row,
        benchmark: raw.benchmark.filter((d) => d.history.length),
        closingDay: raw.benchmark.at(-1),
        fx: readFxSeries(fxQuery, rates),
        pe: readCsi300PE({ knownBy: '2026-01-15', calendar, observations }),
        index: readIndexWeights({ profile, on: '2025-12-31', knownBy }, files),
        wind: mapWindCloses(windQuery, wind),
        calendar: ['SSE', 'NYSE'].map((market) =>
          readMarketCalendar({ ...period, market }, calendar)
        ),
        disclosures,
        cpi: ['2026-01-10', '2026-01-21'].map((day) => readChinaCpi('2025-12', day, cpi)),
        spending: readConsumption({ ...spending, knownBy }, [spending]),
        wage: readWage({ ...wage, knownBy }, [wage])
      },
      null,
      2
    )
  );
}
