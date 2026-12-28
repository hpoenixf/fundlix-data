import test from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../src/index.mts';
import { profile, sibling, fundRows, listedPrice, listedProfile, knownBy } from '../examples/research-inputs.mjs';

const from = '2025-01-02';
const through = '2025-12-31';
const q = { profile, metric: 'unit-nav', from, through, knownBy };
const rows = fundRows.filter(r => r.metric === 'unit-nav');
const first = rows[0];
const last = rows[1];
const compare = (records = rows, query = q) => data.compareFundIntervalBasis(query, records);
const invalid = e => e instanceof data.FundDataError && e.code === 'FUND_DATA_INVALID_CONTRACT';

test('exact two-day-period basis comparison retains original eligible endpoints rather than the later correction', () => {
  // The original same-day helper correctly refuses this different-date pair.
  assert.equal(data.compareFundColumnBasis({ kind: 'fund-record', profile, row: first },
    { kind: 'fund-record', profile, row: last }, knownBy).status, 'incomparable');
  const copy = structuredClone(rows);
  const report = compare(rows.map((row, i) => ({ ...row, source: `synthetic:original-${i}` })));
  assert.equal(report.schemaVersion, 'fundlix-fund-interval-basis@1');
  assert.equal(report.status, 'comparable');
  assert.deepEqual(report.reasons, []);
  assert.equal(report.start.on, from);
  assert.equal(report.end.on, through);
  assert.equal(report.start.column.value, 100);
  assert.equal(report.end.column.value, 102);
  assert.equal(report.start.column.source, 'synthetic:original-0');
  assert.equal(report.end.column.source, 'synthetic:original-1');
  assert.equal(report.end.column.revision, 'v1');
  assert.equal(report.end.column.includesIncome, false);
  assert.equal(report.end.column.currency, 'CNY');
  assert.equal(report.end.column.unit, 'per-share');
  assert.deepEqual(rows, copy);
  const current = compare(rows, { ...q, knownBy: '2026-02-04' });
  assert.equal(current.end.column.value, 103);
  assert.equal(current.end.column.revision, 'v2');
  assert.ok(!Object.hasOwn(report, 'return') && !Object.hasOwn(report, 'difference'));
});

test('exact endpoint gaps, late-only, published null and ambiguity never choose a substitute', () => {
  const nearest = { ...last, observedOn: '2025-12-30', effectiveOn: '2025-12-30' };
  const future = rows[2];
  for (const input of [[first, nearest], [first, future], [first, { ...last, effectiveOn: '2026-02-03' }], [first]]) {
    const result = compare(input);
    assert.equal(result.status, 'incomplete');
    assert.equal(result.end.status, 'missing');
    assert.equal(result.end.column, null);
    assert.ok(!JSON.stringify(result).includes('103'));
  }
  const missingStart = compare([last]);
  assert.equal(missingStart.status, 'incomplete');
  assert.equal(missingStart.start.column, null);
  const empty = compare([first, { ...last, value: null }]);
  assert.equal(empty.status, 'incomplete');
  assert.equal(empty.end.column.value, null);
  assert.equal(empty.end.column.source, last.source);
  const conflict = compare([first, last, { ...last, revision: 'conflict' }]);
  assert.equal(conflict.status, 'incomplete');
  assert.equal(conflict.end.status, 'ambiguous');
  assert.equal(conflict.end.column, null);
});

test('the explicit fund, metric, scale, currency and disclosed methods cannot be silently mixed', () => {
  assert.throws(() => compare([first, { ...last, fund: sibling.fund }]), invalid);
  assert.throws(() => compare([first, { ...last, metric: 'raw-price' }]), invalid);
  assert.throws(() => compare([first, { ...last, currency: 'USD' }]), invalid);
  assert.throws(() => compare(rows, { ...q, metric: 'cash-distribution' }), invalid);
  for (const malformed of [[null], new Array(1), null]) assert.throws(() => compare(malformed), invalid);
  const scale = compare([first, { ...last, unit: 'per-ten-shares' }]);
  assert.equal(scale.status, 'incomparable');
  assert.ok(scale.reasons.includes('different-unit'));
  const priceQuery = { ...q, profile: listedProfile, metric: 'raw-price' };
  const listedStart = { ...listedPrice, observedOn: from, effectiveOn: from, currency: 'USD' };
  assert.ok(compare([listedStart, listedPrice], priceQuery).reasons.includes('different-currency'));
  const adjusted = (row, adjustment, includesIncome = true) => ({ ...row, metric: 'provider-adjusted', adjustment, includesIncome });
  const adjustedQuery = { ...q, metric: 'provider-adjusted' };
  assert.equal(compare([adjusted(first, 'same-method'), adjusted(last, 'same-method')], adjustedQuery).status, 'comparable');
  assert.equal(compare([adjusted(first, null), adjusted(last, null)], adjustedQuery).status, 'unverified');
  assert.ok(compare([adjusted(first, 'method-a'), adjusted(last, 'method-b')], adjustedQuery).reasons.includes('different-basis'));
  assert.ok(compare([adjusted(first, 'method-a', true), adjusted(last, 'method-a', false)], adjustedQuery).reasons.includes('different-income-treatment'));
  assert.equal(compare([first, { ...last, includesIncome: null }]).status, 'unverified');
});

test('invalid intervals reject same or reversed dates and out-of-window cutoff', () => {
  for (const query of [{ ...q, from: through }, { ...q, from: '2026-01-01' },
    { ...q, from: '2025-02-30' }, { ...q, knownBy: '2025-12-30' }])
    assert.throws(() => compare(rows, query), invalid);
});
