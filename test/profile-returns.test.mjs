import assert from 'node:assert/strict';
import test from 'node:test';
import { selectFundProfile, compareAnnualReturns } from '../src/index.mts';
import { profile, sibling, knownBy, annual, overseas } from '../examples/research-inputs.mjs';
const query = { fund: profile.fund, currency: 'CNY', on: '2025-12-31', knownBy };
const read = (...rows) => selectFundProfile(query, rows);
const compare = (patch) => compareAnnualReturns({ ...annual, ...patch });
const fx = (patch) => compareAnnualReturns({ ...overseas, ...patch });

test('same name never merges share, venue, parent, currency or target identities', () => {
  const listed = { ...profile, fund: { ...profile.fund, market: 'SZSE' }, listedAs: '999991.SZ' };
  const usd = { ...profile, currency: 'USD' };
  const versions = [profile, sibling, listed, usd];
  const result = selectFundProfile({ name: profile.name, on: query.on, knownBy }, versions);
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.candidates.length, 4);
  assert.deepEqual(read(...versions).profile, profile);
  assert.equal(read(sibling, listed, usd).status, 'missing');
  assert.equal(read(profile, { ...profile, parentId: 'other' }).status, 'ambiguous');
  const feeder = { ...profile, targetEtf: { market: 'SSE', code: '999990', shareClass: null } };
  assert.deepEqual(read(feeder).profile.targetEtf, feeder.targetEtf);
  assert.equal(read(profile).annualPercent, 0.6);
  assert.equal(selectFundProfile({ ...query, fund: sibling.fund }, versions).annualPercent, 0.9);
});

test('effective and known dates control fee revisions without backfill or double counting', () => {
  const updated = {
    ...profile,
    effectiveOn: '2025-12-01',
    disclosedOn: '2026-01-01',
    revision: 'v2',
    annualPercent: { ...profile.annualPercent, management: 0.4, allIn: 0.55 }
  };
  assert.equal(read(updated, profile).annualPercent, 0.55);
  assert.equal(read(updated, profile).componentPercent, 0.5);
  assert.equal(
    selectFundProfile({ ...query, knownBy: query.on }, [profile, updated]).annualPercent,
    0.6
  );
  assert.equal(selectFundProfile({ ...query, on: '2025-11-30' }, [updated]).status, 'missing');
  assert.equal(selectFundProfile({ ...query, on: '2024-01-01' }, [profile]).status, 'not-incepted');
  assert.equal(
    read({ ...profile, annualPercent: { ...profile.annualPercent, salesService: null } })
      .annualPercent,
    null
  );
  assert.equal(read(profile, { ...profile, revision: 'other' }).status, 'ambiguous');
  assert.throws(() =>
    read({ ...profile, annualPercent: { ...profile.annualPercent, custody: -1 } })
  );
});

test('annual cash-held and adjusted returns use the contract and retain source revisions', () => {
  const r = compare({});
  assert.deepEqual([r.fundReturnPercent, r.benchmarkReturnPercent, r.differencePoints], [5, 4, 1]);
  assert.equal(r.benchmark.revision, 'v1');
  assert.equal(r.profile.benchmark.id, 'DEMO-TR');
  const { distributions, ...rest } = annual.fund;
  const adjusted = { ...rest, basis: 'adjusted-nav', end: { ...rest.end, value: 105 } };
  assert.equal(compare({ fund: adjusted }).fundReturnPercent, 5);
  assert.equal(compare({ fund: { ...adjusted, distributions } }).reason, 'invalid-nav-basis');
  assert.equal(compare({ fund: rest }).reason, 'unknown-distributions');
  assert.equal(compare({ fund: { ...rest, distributions: [] } }).differencePoints, -2);
});

test('wrong contract, year, currency, share or unavailable data block a comparison', () => {
  const { fund, benchmark, profile: p } = annual;
  for (const [patch, reason] of [
    [{ benchmark: { ...benchmark, id: p.trackingIndex } }, 'contract-mismatch'],
    [{ benchmark: { ...benchmark, basis: 'price' } }, 'contract-mismatch'],
    [
      { profile: { ...p, benchmark: { ...p.benchmark, basis: 'composite' } } },
      'composite-contract'
    ],
    [{ profile: { ...p, benchmark: null } }, 'unknown-contract'],
    [{ fund: { ...fund, identity: sibling.fund } }, 'share-mismatch'],
    [{ fund: { ...fund, end: null } }, 'missing-or-misaligned-boundary'],
    [
      { benchmark: { ...benchmark, start: { ...benchmark.start, on: '2024-12-30' } } },
      'missing-or-misaligned-boundary'
    ],
    [{ benchmark: { ...benchmark, disclosedOn: '2026-02-02' } }, 'not-yet-disclosed'],
    [{ benchmark: { ...benchmark, currency: 'USD' } }, 'contract-mismatch'],
    [{ year: 2026 }, 'incomplete-year']
  ]) {
    assert.equal(compare(patch).reason, reason);
    assert.equal(compare(patch).differencePoints, null);
  }
});
test('USD return, translation, interaction and unexplained difference stay separate', () => {
  const r = fx({});
  assert.equal(r.benchmarkReturnPercent, 4.5);
  assert.equal(r.attribution.assetPercent, 10);
  assert.equal(r.attribution.fxPercent, -5);
  assert.equal(r.attribution.interactionPoints, -0.5);
  assert.equal(r.fundReturnPercent, 5);
  assert.equal(r.unexplainedPoints, 0.5);
  const x = overseas.fx;
  const inverse = fx({
    fx: {
      ...x,
      quote: 'USD-per-CNY',
      start: { ...x.start, value: 1 / 7 },
      end: { ...x.end, value: 1 / 6.65 }
    }
  });
  assert.equal(inverse.benchmarkReturnPercent, 4.5);
  assert.deepEqual(inverse.attribution.cnyPerUsd, [7, 6.65]);
  const already = compare({ fx: x });
  assert.equal(already.benchmarkReturnPercent, 4);
  assert.equal(already.attribution, null);
});
test('FX requires original single-currency evidence and matching policy, fixing and dates', () => {
  const { benchmark, fx: x } = overseas;
  for (const patch of [
    { fx: undefined },
    { benchmark: { ...benchmark, multiCurrency: true } },
    { benchmark: { ...benchmark, hedged: null } },
    { profile: { ...profile, fx: null } },
    { fx: { ...x, quote: 'other' } },
    { fx: { ...x, fixing: '15:00' } },
    { fx: { ...x, timeZone: 'UTC' } },
    { fx: { ...x, end: { ...x.end, on: '2025-12-30' } } },
    { fx: { ...x, disclosedOn: '2026-02-02' } },
    { fx: { ...x, start: { ...x.start, value: 0 } } }
  ])
    assert.equal(fx(patch).status, 'incomparable');
});

test('manager identity samples from #8 keep the two feeders separate from the listed ETF', () => {
  // Public identities only. Unknown fees are intentionally not inferred.
  const targetEtf = { market: 'SSE', code: '510310', shareClass: null };
  const feeders = ['110020', '007339'].map((code, i) => ({
    ...profile,
    source: 'https://www.efunds.com.cn/fund/' + code + '.shtml',
    disclosedOn: '2026-12-19',
    retrievedAt: '2026-12-19T12:00:00Z',
    effectiveOn: '2026-12-19',
    fund: { market: 'CN-OTC', code, shareClass: i ? 'C' : 'A' },
    name: '沪深300ETF联接',
    targetEtf,
    parentId: 'demo-feeder',
    benchmark: null,
    trackingIndex: null,
    fx: null,
    distribution: null,
    annualPercent: { management: null, custody: null, salesService: null, allIn: null },
    transactionPercent: { subscription: null, redemption: null }
  }));
  const dates = { on: '2026-12-19', knownBy: '2026-12-19' };
  assert.equal(
    selectFundProfile({ ...dates, name: feeders[0].name }, feeders).candidates.length,
    2
  );
  for (const { fund } of feeders) {
    const selected = selectFundProfile({ ...dates, fund, currency: 'CNY' }, feeders);
    assert.deepEqual(selected.profile.targetEtf, targetEtf);
    assert.equal(selected.annualPercent, null);
  }
  assert.equal(
    selectFundProfile({ ...dates, fund: targetEtf, currency: 'CNY' }, feeders).status,
    'missing'
  );
});
