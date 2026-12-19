import assert from 'node:assert/strict';
import test from 'node:test';
import { selectFundProfile } from '../src/index.mts';
import { profile, sibling, knownBy } from '../examples/research-inputs.mjs';
const query = { fund: profile.fund, currency: 'CNY', on: '2025-12-31', knownBy };
const read = (...rows) => selectFundProfile(query, rows);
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
  assert.equal(read(profile).profile.annualPercent.salesService, 0);
  assert.equal(
    selectFundProfile({ ...query, fund: sibling.fund }, versions).profile.annualPercent
      .salesService,
    0.3
  );
});

test('effective and known dates control fee revisions without backfill or double counting', () => {
  const updated = {
    ...profile,
    effectiveOn: '2025-12-01',
    disclosedOn: '2026-01-01',
    revision: 'v2',
    annualPercent: { ...profile.annualPercent, management: 0.4, allIn: 0.55 }
  };
  assert.equal(read(updated, profile).profile.annualPercent.allIn, 0.55);
  assert.equal(read(updated, profile).profile.annualPercent.management, 0.4);
  assert.equal(
    selectFundProfile({ ...query, knownBy: query.on }, [profile, updated]).profile.annualPercent
      .management,
    0.5
  );
  assert.equal(selectFundProfile({ ...query, on: '2025-11-30' }, [updated]).status, 'missing');
  assert.equal(selectFundProfile({ ...query, on: '2024-01-01' }, [profile]).status, 'not-incepted');
  assert.equal(
    read({ ...profile, annualPercent: { ...profile.annualPercent, salesService: null } }).profile
      .annualPercent.salesService,
    null
  );
  assert.equal(read(profile, { ...profile, revision: 'other' }).status, 'ambiguous');
  assert.throws(() =>
    read({ ...profile, annualPercent: { ...profile.annualPercent, custody: -1 } })
  );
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
    assert.equal(selected.profile.annualPercent.management, null);
  }
  assert.equal(
    selectFundProfile({ ...dates, fund: targetEtf, currency: 'CNY' }, feeders).status,
    'missing'
  );
});
