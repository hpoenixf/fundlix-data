import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFundColumnBasis, compareFundObservations, readFundSeries } from '../src/index.mts';
import {
  profile,
  sibling,
  knownBy,
  fundRows,
  levels,
  listedProfile,
  listedPrice
} from '../examples/research-inputs.mjs';

const day = '2025-12-31';
const nav = fundRows.find(
  (r) => r.metric === 'unit-nav' && r.observedOn === day && r.revision === 'v1'
);
const correction = fundRows.find((r) => r.metric === 'unit-nav' && r.revision === 'v2');
const adjusted = fundRows.find((r) => r.metric === 'provider-adjusted');
const cash = fundRows.find((r) => r.metric === 'cash-distribution');
const obs = {
  fund: listedProfile.fund,
  metric: 'unit-nav',
  basis: 'per-share-unadjusted',
  currency: 'CNY',
  unit: 'currency-per-share',
  value: '1.2345000',
  observedOn: day,
  reportPeriodEnd: null,
  disclosedOn: '2026-01-10',
  retrievedAt: '2026-03-05T10:00:00.000Z',
  status: 'available',
  source: {
    provider: 'fictional-one',
    reference: 'synthetic:original',
    identityEvidence: 'synthetic'
  }
};
const observation = (row = obs) => ({ kind: 'observation', row });
const record = (row = nav, selectedProfile = profile) => ({
  kind: 'fund-record',
  profile: selectedProfile,
  row
});
const benchmark = (row = levels[0]) => ({ kind: 'benchmark', profile, row });
const inspect = (left, right, by = knownBy) => compareFundColumnBasis(left, right, by);

test('same-share same-day original basis can be compared; no decimal or locator change', () => {
  const left = observation(),
    right = observation({
      ...obs,
      value: '1.2346',
      source: { ...obs.source, provider: 'fictional-two', reference: 'synthetic:another' }
    });
  const input = structuredClone([left, right]);
  const result = inspect(left, right);
  assert.equal(result.schemaVersion, 'fundlix-fund-column-basis@1');
  assert.equal(result.status, 'comparable');
  assert.deepEqual(result.reasons, []);
  assert.equal(result.left.value, '1.2345000');
  assert.deepEqual(result.left.source, obs.source);
  assert.equal(result.left.revision, null);
  assert.equal(result.left.effectiveOn, null);
  assert.equal(result.right.value, '1.2346');
  assert.deepEqual([left, right], input);
  // Existing real decimal cross-source comparison is still authoritative.
  const query = { fund: obs.fund, metric: obs.metric, on: day, knownBy };
  const cross = compareFundObservations(query, [obs], [right.row]);
  assert.equal(cross.status, 'conflict');
  assert.equal(cross.difference, '0.0001');
});

test('different shares, units, currencies, price and NAV are visibly different, never a missing or zero difference', () => {
  const otherShare = { ...nav, fund: sibling.fund };
  const classes = inspect(record(), record(otherShare, sibling));
  assert.equal(classes.status, 'incomparable');
  assert.deepEqual(classes.reasons, ['different-fund-share']);
  assert.equal(classes.right.value, nav.value);
  const price = observation({ ...obs, metric: 'close', basis: 'close-unadjusted' });
  const prices = inspect(observation(), price);
  assert.equal(prices.status, 'incomparable');
  assert.ok(prices.reasons.includes('different-metric'));
  assert.ok(prices.reasons.includes('different-basis'));
  assert.equal(prices.right.value, obs.value);
  assert.equal(prices.right.metric, 'close');
  assert.equal(
    inspect(record(cash), record({ ...cash, unit: 'per-share', currency: 'USD' })).status,
    'incomparable'
  );
  assert.ok(
    inspect(record(cash), record({ ...cash, unit: 'per-share', currency: 'USD' })).reasons.includes(
      'different-unit'
    )
  );
  const listed = inspect(
    record({ ...nav, fund: listedProfile.fund }, listedProfile),
    record(listedPrice, listedProfile)
  );
  assert.equal(listed.status, 'incomparable');
  assert.ok(listed.reasons.includes('different-metric'));
});

test('cumulative and unknown adjusted values cannot be certified as total return or comparable', () => {
  for (const [metric, basis] of [
    ['cumulative-nav', 'cumulative'],
    ['adjusted-nav', 'adjusted']
  ]) {
    const col = observation({ ...obs, metric, basis });
    const result = inspect(col, col);
    assert.equal(result.status, 'unverified');
    assert.equal(result.left.includesIncome, null);
    assert.equal(result.left.value, obs.value);
    assert.ok(result.reasons.includes('left:basis-unverified'));
  }
  assert.equal(inspect(record(adjusted), record(adjusted)).status, 'unverified');
  const documented = {
    ...adjusted,
    adjustment: 'synthetic-reinvest-ex-date',
    includesIncome: true
  };
  assert.equal(inspect(record(documented), record(documented)).status, 'comparable');
  assert.equal(
    inspect(record(documented), record({ ...documented, adjustment: 'synthetic-new-method' }))
      .status,
    'incomparable'
  );
});

test('cash dividend warning is separate from raw comparison; no return is calculated', () => {
  const documented = {
    ...adjusted,
    adjustment: 'synthetic-reinvest-ex-date',
    includesIncome: true
  };
  const pair = inspect(record(documented), record(cash));
  assert.equal(pair.status, 'incomparable');
  assert.equal(pair.cashTreatment, 'do-not-add-income-already-included');
  assert.equal(pair.right.unit, 'per-ten-shares');
  assert.equal(pair.right.value, 3);
  assert.equal(inspect(record(cash), record(adjusted)).cashTreatment, 'income-treatment-unknown');
  assert.equal(inspect(record(nav), record(cash)).cashTreatment, 'not-a-return-calculation');
  assert.equal(inspect(record(cash), record(cash)).cashTreatment, null);
  assert.equal(
    inspect(record(documented), record({ ...cash, fund: sibling.fund }, sibling)).cashTreatment,
    null
  );
  assert.equal(pair.left.value, adjusted.value);
});

test('later correction remains unavailable by cutoff, revisions and dates stay attributable', () => {
  const result = inspect(record(nav), record(correction));
  assert.equal(result.status, 'incomplete');
  assert.equal(result.left.value, 102);
  assert.equal(result.right.revision, 'v2');
  assert.equal(result.right.disclosedOn, '2026-02-03');
  assert.equal(result.right.source, correction.source);
  assert.equal(result.right.value, null);
  assert.ok(result.reasons.includes('right:publication-after-cutoff'));
  const later = inspect(record(nav), record(correction), '2026-02-03');
  assert.equal(later.status, 'comparable');
  assert.equal(later.right.value, 103);
  const series = readFundSeries(
    { profile, from: day, through: day, knownBy },
    [nav, correction],
    []
  );
  assert.equal(series.series.find((column) => column.metric === 'unit-nav').days[0].row.value, 102);
  const futureEffective = { ...nav, effectiveOn: '2026-02-03' };
  const future = inspect(record(nav), record(futureEffective));
  assert.equal(future.right.value, null);
  assert.ok(future.reasons.includes('right:effective-after-cutoff'));
  assert.throws(
    () => inspect(record(nav), record({ ...futureEffective, revision: '' })),
    /INVALID_CONTRACT/
  );
  const uncertain = inspect(observation(), observation({ ...obs, disclosedOn: null }));
  assert.equal(uncertain.status, 'incomplete');
  assert.equal(uncertain.right.value, null);
  assert.ok(uncertain.reasons.includes('right:publication-unknown'));
});

test('benchmark points preserve contract, return basis and currency, and are not fund amounts', () => {
  const b = benchmark({ ...levels[0], observedOn: day, effectiveOn: day });
  const result = inspect(record(), b);
  assert.equal(result.status, 'incomparable');
  assert.equal(result.right.basis, 'total-return');
  assert.equal(result.right.unit, 'points');
  assert.equal(result.right.currency, 'USD');
  assert.equal(result.right.benchmarkId, profile.benchmark.id);
  assert.ok(result.reasons.includes('different-metric'));
  assert.equal(inspect(b, b).status, 'comparable');
  assert.throws(() => inspect(b, benchmark({ ...b.row, basis: 'price' })), /INVALID_CONTRACT/);
});

test('original malformed rows and scope mismatches remain invalid, missing not zero, synthetic not live', () => {
  assert.throws(
    () => inspect(observation({ ...obs, basis: 'cumulative' }), observation()),
    /INVALID_CONTRACT/
  );
  assert.throws(
    () => inspect(record({ ...nav, fund: sibling.fund }), record()),
    /INVALID_CONTRACT/
  );
  assert.throws(() => inspect(record(), record(), '2026-02-30'), /INVALID_CONTRACT/);
  const missing = inspect(record(), record({ ...nav, value: null }));
  assert.equal(missing.status, 'incomplete');
  assert.equal(missing.right.value, null);
  assert.equal(
    inspect(
      observation(),
      observation({ ...obs, source: { ...obs.source, identityEvidence: 'verified-response' } })
    ).status,
    'incomparable'
  );
});
