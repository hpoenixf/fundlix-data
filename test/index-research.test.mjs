import test from 'node:test';
import assert from 'node:assert/strict';
import { compareIndexWeights, rankCsi300PE, readHiThinkHoldings } from '../src/index.mts';
import { valuation, weights } from '../examples/research-inputs.mjs';
const rank = (patch) => rankCsi300PE({ ...valuation, ...patch });
const compare = (patch) => compareIndexWeights({ ...weights, ...patch });
const { observations: pe } = valuation;
const { portfolio, versions } = weights;

test('inclusive ranks report the actual denominator and never claim a five-year history from four months', () => {
  const r = rank({});
  assert.equal(r.months, 60);
  assert.equal(r.evidence.length, 60);
  assert.equal(r.evidence[0].month, '2021-01');
  assert.equal(r.evidence.at(-1).day, '2025-12-31');
  assert.equal(r.currentIncluded, true);
  assert.equal(r.completeFiveYears, false);
  assert.equal(r.validMonths, 4);
  assert.equal(r.countAtOrBelow, 3);
  assert.equal(r.percentile, 75);
  const all = r.evidence.map(({ month }, i) => ({
    ...pe[0],
    observedOn: month + '-28',
    value: i + 1
  }));
  const full = rank({
    calendar: { ...valuation.calendar, lastTradingDays: all.map((x) => x.observedOn) },
    observations: all
  });
  assert.equal(full.completeFiveYears, true);
  assert.equal(full.percentile, 100);
});
test('declared month end is mandatory, with no fallback on gaps, duplicates or future disclosures', () => {
  for (const [rows, reason] of [
    [[], 'month-end-missing'],
    [[...pe, pe[3]], 'ambiguous-month-end'],
    [[{ ...pe[3], observedOn: '2025-12-30' }], 'month-end-missing'],
    [[{ ...pe[3], disclosedOn: '2026-01-16' }], 'month-end-missing'],
    [[{ ...pe[3], value: 0 }], 'invalid-pe'],
    [[{ ...pe[3], value: null }], 'invalid-pe'],
    [[{ ...pe[3], aggregation: null }], 'unknown-method']
  ]) {
    const r = rank({ observations: rows });
    assert.equal(r.evidence.at(-1).reason, reason);
    assert.equal(r.currentIncluded, false);
    assert.equal(r.percentile, null);
  }
  const r = rank({
    observations: [...pe, { ...pe[3], observedOn: '2026-01-30', disclosedOn: '2026-02-01' }]
  });
  assert.equal(r.validMonths, 4);
  assert.throws(() => rank({ observations: [{ ...pe[0], index: 'ETF' }] }));
  assert.throws(() =>
    rank({ calendar: { ...valuation.calendar, lastTradingDays: ['2025-12-30', '2025-12-31'] } })
  );
  assert.throws(() => rank({ months: 0 }));
});
test('valuation methodologies cannot be spliced', () => {
  const r = rank({
    months: 4,
    observations: [
      { ...pe[0], aggregation: 'other' },
      { ...pe[1], lossTreatment: 'include' },
      ...pe.slice(2)
    ]
  });
  assert.equal(r.validMonths, 2);
  assert.equal(r.percentile, 50);
  assert.equal(r.evidence[0].reason, 'method-changed');
  const back = rank({
    months: 4,
    observations: [pe[0], { ...pe[1], aggregation: 'other' }, ...pe.slice(2)]
  });
  assert.equal(back.validMonths, 2);
  assert.equal(back.evidence[0].reason, 'method-changed');
});
test('only published, effective index versions are eligible, including on rebalance day', () => {
  const r = compare({});
  assert.equal(r.index.revision, 'v1');
  assert.equal(r.rows[0].differencePoints, 2);
  const on = '2026-01-05';
  const after = compare({ on, portfolio: { ...portfolio, reportPeriodEnd: on } });
  assert.equal(after.index.revision, 'v2');
  assert.equal(after.rows[0].differencePoints, -2);
  for (const history of [
    [],
    [versions[1]],
    [{ ...versions[0], disclosedOn: '2026-02-02' }],
    [{ ...versions[0], through: '2025-12-30' }],
    [{ ...versions[0], index: 'OTHER' }]
  ])
    assert.equal(compare({ versions: history }).reason, 'historical-index-missing');
  assert.equal(compare({ versions: [versions[0], versions[0]] }).reason, 'ambiguous-index');
});
test('market-qualified identifiers survive renaming, omissions in top lists remain unknown', () => {
  const first = { ...portfolio.holdings[0], name: 'New name' };
  const partial = {
    ...portfolio,
    coverage: 'top-holdings',
    holdings: [first, { ...first, security: '999901.SZ' }]
  };
  const r = compare({ portfolio: partial });
  assert.equal(r.fullCoverage, false);
  assert.equal(r.rows.length, 3);
  assert.equal(r.rows[0].differencePoints, 2);
  assert.equal(r.rows[1].indexPercent, 0);
  assert.equal(r.rows[2].fundPercent, null);
  assert.equal(r.rows[2].differencePoints, null);
  const incomplete = {
    ...versions[0],
    complete: false,
    holdings: versions[0].holdings.slice(0, 1)
  };
  assert.equal(compare({ versions: [incomplete] }).rows[1].indexPercent, null);
  assert.throws(() => compare({ portfolio: { ...portfolio, holdings: [first] } }));
  assert.throws(() => compare({ portfolio: { ...partial, holdings: [first, first] } }));
});
test('incompatible dates, unknown denominator and subsequent revisions block weight comparison', () => {
  const first = portfolio.holdings[0];
  assert.equal(compare({ on: '2025-12-30' }).reason, 'period-mismatch');
  assert.equal(
    compare({ versions: [{ ...versions[0], denominator: 'equities-only' }] }).reason,
    'denominator-mismatch'
  );
  for (const patch of [
    { disclosedOn: null },
    { modifiedOn: '2026-02-04' },
    { denominator: null }
  ]) {
    const holdings = [{ ...first, ...patch }, portfolio.holdings[1]];
    assert.equal(compare({ portfolio: { ...portfolio, holdings } }).status, 'incomparable');
  }
});
test('the existing disclosed holdings projection can supply positions without filling missing weights', async () => {
  const stamp = (day) => Date.parse(day + 'T00:00:00+08:00');
  const data = await readHiThinkHoldings({
    thscode: weights.profile.listedAs,
    apiKey: 'synthetic',
    now: () => new Date(portfolio.retrievedAt),
    fetchImpl: async () =>
      Response.json({
        code: 0,
        data: {
          item: [
            {
              thscode: '999901.SH',
              hold_ratio: 6,
              asset_type: 'stock',
              end_date_ms: stamp(weights.on),
              publish_date_ms: stamp(portfolio.disclosedOn)
            }
          ]
        }
      })
  });
  assert.equal(data.status, 'available');
  const r = compare({
    portfolio: {
      ...portfolio,
      coverage: data.coverage,
      reportPeriodEnd: data.reportPeriodEnd,
      holdings: data.holdings
    }
  });
  assert.equal(r.rows[0].differencePoints, 2);
  assert.equal(r.rows[1].differencePoints, null);
});

test('a superseded file cannot revive after the newest effective version expires', () => {
  const earlier = { ...versions[0], effectiveOn: '2025-01-01', through: '2026-06-30' };
  const expired = { ...versions[0], through: '2025-12-30' };
  assert.equal(compare({ versions: [earlier, expired] }).reason, 'historical-index-missing');
  assert.equal(
    compare({ portfolio: { ...portfolio, coverage: 'top-holdings', holdings: [] } }).reason,
    'empty-holdings'
  );
});
