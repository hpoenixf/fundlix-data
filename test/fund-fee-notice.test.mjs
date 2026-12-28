import test from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../src/index.mts';
import { profile, sibling } from '../examples/research-inputs.mjs';

const a = profile.fund, c = sibling.fund;
const percent = value => ({ unit: 'percent-per-year', value });
const publication = (disclosedOn, revision = 'v1') => ({
  source: 'synthetic:manager-announcement', revision, disclosedOn, retrievedAt: '2026-03-01T00:00:00Z'
});
const old = {
  ...publication('2025-11-01'), noticeId: '2025-rates', fund: a, currency: 'CNY', feeType: 'management',
  applicability: 'confirmed', effectiveFrom: '2025-11-01', effectiveThrough: '2026-01-31',
  previousRate: null, rate: percent('0.5000'), disclosedChange: 'unknown', locator: 'p. 3, section 2'
};
const changed = {
  ...old, ...publication('2026-01-15'), noticeId: '2026-reduction', effectiveFrom: '2026-02-01',
  effectiveThrough: null, previousRate: percent('0.5000'), rate: percent('0.4000'), disclosedChange: 'reduced',
  locator: 'p. 4, clause 3.1'
};
const correction = { ...changed, ...publication('2026-02-10', 'v2'), rate: percent('0.4500'), locator: 'p. 1, correction' };
const q = (fund, on, knownBy = on, feeType = 'management', currency = 'CNY') => ({ fund, currency, on, knownBy, feeType });
const select = (query, rows) => data.selectFundFeeNotice(query, rows);
const invalid = e => e instanceof data.FundDataError && e.code === 'FUND_DATA_INVALID_CONTRACT';

test('exact share and original effective window, with later correction excluded at earlier cutoff', () => {
  const rows = [old, changed, correction];
  const before = select(q(a, '2026-01-31'), rows);
  assert.equal(before.schemaVersion, 'fundlix-fund-fee-notice@1');
  assert.equal(before.status, 'available');
  assert.deepEqual(before.row.rate, percent('0.5000'));
  const start = select(q(a, '2026-02-01'), rows);
  assert.equal(start.status, 'available');
  assert.equal(start.row.locator, changed.locator);
  assert.equal(start.row.revision, 'v1');
  assert.deepEqual(start.row.previousRate, percent('0.5000'));
  assert.deepEqual(start.row.rate, percent('0.4000'));
  assert.ok(!JSON.stringify(start).includes('0.4500'));
  const later = select(q(a, '2026-02-01', '2026-02-10'), rows);
  assert.deepEqual(later.row.rate, percent('0.4500'));
  assert.equal(later.row.locator, correction.locator);
  assert.equal(later.row.revision, 'v2');
  assert.deepEqual(later.history.filter(r => r.noticeId === changed.noticeId).map(r => r.revision), ['v2', 'v1']);
  assert.deepEqual(select(q(a, '2026-02-01', '2026-02-10'), [...rows].reverse()), later);
  assert.equal(select(q(a, '2026-02-01'), [{ ...changed, fund: c }]).status, 'missing');
  assert.equal(select(q(c, '2026-02-01'), [{ ...changed, fund: c }]).row.fund.shareClass, 'C');
  assert.equal(select(q(a, '2026-02-01', '2026-02-01', 'custody'), rows).status, 'missing');
  const usd = { ...changed, currency: 'USD' };
  assert.equal(select(q(a, '2026-02-01'), [usd]).status, 'missing');
  assert.equal(select(q(a, '2026-02-01', '2026-02-01', 'management', 'USD'), [usd]).row.currency, 'USD');
});

test('explicit unchanged, zero, missing rate, unknown applicability and conflicting statements are separate', () => {
  const query = q(a, '2026-02-01');
  const unchanged = { ...changed, previousRate: percent('0.00'), rate: percent('0.0000'), disclosedChange: 'unchanged' };
  const same = select(query, [unchanged]);
  assert.equal(same.status, 'available');
  assert.equal(same.row.disclosedChange, 'unchanged');
  assert.equal(same.row.rate.value, '0.0000');
  assert.equal(select(query, []).status, 'missing');
  const unknownRate = select(query, [{ ...changed, rate: null, disclosedChange: 'unknown' }]);
  assert.equal(unknownRate.status, 'unresolved');
  assert.equal(unknownRate.reason, 'unknown-rate');
  assert.equal(unknownRate.row, null);
  const uncertain = select(query, [{ ...changed, applicability: 'unknown' }]);
  assert.equal(uncertain.status, 'unresolved');
  assert.equal(uncertain.reason, 'unknown-applicability');
  assert.equal(uncertain.row, null);
  for (const pair of [[changed, { ...changed, revision: 'tie' }], [changed, { ...changed, noticeId: 'overlap' }]]) {
    const conflict = select(query, pair);
    assert.equal(conflict.status, 'ambiguous');
    assert.equal(conflict.row, null);
  }
  assert.equal(select(query, [changed, { ...changed, noticeId: 'maybe', applicability: 'unknown' }]).status, 'unresolved');
});

test('a later known correction narrows the window without resurrecting the old version', () => {
  const correctedWindow = { ...correction, effectiveFrom: '2026-02-15' };
  const rows = [changed, correctedWindow];
  assert.equal(select(q(a, '2026-02-01', '2026-02-02'), rows).status, 'available');
  const after = select(q(a, '2026-02-01', '2026-02-10'), rows);
  assert.equal(after.status, 'missing');
  assert.equal(after.row, null);
  assert.deepEqual(after.history.map(r => r.revision), ['v2', 'v1']);
  // A corrected declaration can change which share or fee the clause covers.
  // Never retain the older A-rate merely by filtering A before revision selection.
  const scopeCorrections = [{ ...correction, fund: c }, { ...correction, feeType: 'custody' }, { ...correction, currency: 'USD' }];
  for (const revised of scopeCorrections) {
    assert.equal(select(q(a, '2026-02-01', '2026-02-02'), [changed, revised]).status, 'available');
    const result = select(q(a, '2026-02-01', '2026-02-10'), [changed, revised]);
    assert.equal(result.status, 'missing');
    assert.equal(result.row, null);
    assert.deepEqual(result.history.map(r => r.revision), ['v2', 'v1']);
  }
  const reopened = select(q(a, '2026-02-15'), rows);
  assert.equal(reopened.row.revision, 'v2');
  const basisPoints = { ...changed, previousRate: { unit: 'basis-points-per-year', value: '50.00' },
    rate: { unit: 'basis-points-per-year', value: '40.00' } };
  const returned = select(q(a, '2026-02-01'), [basisPoints]);
  assert.deepEqual(returned.row.rate, basisPoints.rate);
  assert.deepEqual(returned.row.previousRate, basisPoints.previousRate);
  assert.ok(!Object.hasOwn(returned, 'feeSavings') && !Object.hasOwn(returned, 'difference'));
});

test('invalid windows, contradictory same-unit declarations, malformed rates and missing provenance fail closed', () => {
  const query = q(a, '2026-02-01');
  for (const row of [
    { ...changed, effectiveThrough: '2026-01-31' },
    { ...changed, effectiveFrom: '2026-02-30' },
    { ...changed, rate: percent('NaN') }, { ...changed, rate: percent('100.000000000001') },
    { ...changed, rate: { unit: 'percent', value: '0.4' } },
    { ...changed, disclosedChange: 'unchanged' }, { ...changed, disclosedChange: 'increased' },
    { ...changed, locator: '' }, { ...changed, retrievedAt: '2026-01-13T00:00:00Z' },
    { ...changed, fund: { ...a, shareClass: null } }, { ...changed, currency: null }, { ...changed, extra: 'unexpected' }, null
  ]) assert.throws(() => select(query, [row]), invalid);
  assert.throws(() => select(q(a, '2026-02-01', '2026-01-31'), [changed]), invalid);
  assert.throws(() => select(query, new Array(1)), invalid);
});
