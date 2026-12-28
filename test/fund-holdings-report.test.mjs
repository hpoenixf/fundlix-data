import test from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../src/index.mts';
import { profile, sibling, listedProfile } from '../examples/research-inputs.mjs';

const a = profile.fund, c = sibling.fund, target = listedProfile.fund;
const period = '2025-12-31';
const p = (disclosedOn, revision = 'v1') => ({ source: 'synthetic:manager-quarterly-report', revision, disclosedOn, retrievedAt: '2026-03-01T00:00:00Z' });
const stock = { asset: 'stock', market: 'NYSE', security: 'EXAMPLE.NYSE', name: 'Example', weight: '4.0000', locator: 'p. 5, table 1, row 1' };
const noWeight = { ...stock, market: 'NASDAQ', security: 'EXAMPLE.NASDAQ', name: null, weight: null, locator: 'p. 5, table 1, row 2' };
const zero = { ...stock, security: 'ZERO.NYSE', weight: '0.0000', locator: 'p. 5, table 1, row 3' };
const report = { ...p('2026-01-15'), reportId: 'quarterly-stock-a', fund: a, currency: 'CNY',
  scopeEvidence: 'confirmed', reportPeriodEnd: period, assetScope: 'stock', coverage: 'top-holdings',
  denominator: 'fund-net-assets', unit: 'percent', locator: 'p. 5, section 5.3', holdings: [stock, noWeight, zero] };
const correction = { ...report, ...p('2026-02-10', 'v2'), holdings: [{ ...stock, weight: '5.0000' }, noWeight, zero], locator: 'p. 1, corrected table' };
const q = (fund = a, reportPeriodEnd = period, knownBy = '2026-01-31', assetScope = 'stock', currency = 'CNY') => ({ fund, currency, reportPeriodEnd, knownBy, assetScope });
const read = (query, rows) => data.selectFundHoldingsReport(query, rows);
const invalid = e => e instanceof data.FundDataError && e.code === 'FUND_DATA_INVALID_CONTRACT';

test('report period, share class/currency, feeder target and table asset scope never alias', () => {
  const old = { ...report, reportId: 'older', reportPeriodEnd: '2025-09-30' };
  const cReport = { ...report, fund: c, reportId: 'c-only' };
  const etf = { ...report, fund: target, reportId: 'target-etf' };
  const usd = { ...report, currency: 'USD', reportId: 'usd-only' };
  const bond = { ...report, assetScope: 'bond', reportId: 'bonds', holdings: [{ ...stock, asset: 'bond' }] };
  const inputs = [old, cReport, etf, usd, bond];
  assert.equal(read(q(), inputs).status, 'missing');
  const result = read(q(), [report, ...inputs]);
  assert.equal(result.schemaVersion, 'fundlix-fund-holdings-report@1');
  assert.equal(result.status, 'available');
  assert.deepEqual(result.row, report);
  assert.deepEqual(result.history, [report]);
  // Public manager report URLs in the current README are already 258 chars.
  const longReference = 'https://example.invalid/' + 'a'.repeat(253);
  assert.equal(read(q(), [{ ...report, source: longReference }]).row.source, longReference);
  assert.equal(read(q(c), inputs).row.reportId, 'c-only');
  assert.equal(read(q(target), inputs).row.reportId, 'target-etf');
  assert.equal(read(q(a, period, '2026-01-31', 'stock', 'USD'), inputs).row.reportId, 'usd-only');
  assert.equal(read(q(a, period, '2026-01-31', 'bond'), inputs).row.reportId, 'bonds');
});

test('whole report revisions before cutoff are retained without later values or per-position backfill', () => {
  const input = [report, correction];
  const earlier = read(q(), input);
  assert.equal(earlier.row.revision, 'v1');
  assert.equal(earlier.row.holdings[0].weight, '4.0000');
  assert.ok(!JSON.stringify(earlier).includes('5.0000'));
  assert.equal(read(q(a, period, '2026-01-14'), input).status, 'missing');
  const later = read(q(a, period, '2026-02-10'), input);
  assert.equal(later.row.revision, 'v2');
  assert.equal(later.row.holdings[0].weight, '5.0000');
  assert.equal(later.row.locator, correction.locator);
  assert.deepEqual(later.history.map(r => r.revision), ['v2', 'v1']);
  const shortened = { ...correction, coverage: 'reported-subset', holdings: [{ ...stock, weight: null }] };
  const revised = read(q(a, period, '2026-02-10'), [report, shortened]);
  assert.equal(revised.row.holdings.length, 1);
  assert.equal(revised.row.holdings[0].weight, null);
  assert.equal(revised.row.coverage, 'reported-subset');
  assert.deepEqual(read(q(a, period, '2026-02-10'), [...input].reverse()), later);
});

test('missing and actual zero, coverage and denominator/unit stay as originally disclosed', () => {
  const result = read(q(), [{ ...report, denominator: null, coverage: 'reported-subset' }]);
  assert.equal(result.row.denominator, null);
  assert.equal(result.row.coverage, 'reported-subset');
  assert.deepEqual(result.row.holdings.map(r => r.weight), ['4.0000', null, '0.0000']);
  assert.equal(result.row.holdings[1].name, null);
  assert.equal(result.row.holdings[0].locator, stock.locator);
  assert.equal(result.row.holdings[1].market, 'NASDAQ');
  assert.ok(!Object.hasOwn(result, 'totalWeight') && !Object.hasOwn(result, 'overlap'));
  const unknown = read(q(), [{ ...report, coverage: 'unknown', unit: null, denominator: null }]);
  assert.equal(unknown.row.unit, null);
  assert.equal(unknown.row.holdings[0].weight, '4.0000');
  assert.equal(unknown.row.coverage, 'unknown');
  const fraction = read(q(), [{ ...report, unit: 'fraction', holdings: [{ ...stock, weight: '0.040000' }] }]);
  assert.equal(fraction.row.unit, 'fraction');
  assert.equal(fraction.row.holdings[0].weight, '0.040000');
  const complete = read(q(), [{ ...report, coverage: 'complete' }]);
  assert.equal(complete.row.assetScope, 'stock');
  assert.equal(complete.row.coverage, 'complete');
  const empty = read(q(), [{ ...report, holdings: [], coverage: 'unknown' }]);
  assert.deepEqual(empty.row.holdings, []);
  assert.equal(empty.row.coverage, 'unknown');
});

test('duplicate or conflicting reports cannot be combined and a corrected scope cannot revive old evidence', () => {
  const q2 = q(a, period, '2026-02-10');
  for (const rows of [[report, report], [report, { ...report, reportId: 'another', holdings: [zero] }], [report, { ...report, revision: 'same-day' }]]) {
    const result = read(q(), rows);
    assert.equal(result.status, 'ambiguous');
    assert.equal(result.row, null);
    assert.equal(result.history.length, 2);
  }
  const unknown = read(q(), [{ ...report, scopeEvidence: 'unknown' }]);
  assert.equal(unknown.status, 'unresolved');
  assert.equal(unknown.row, null);
  for (const revised of [{ ...correction, fund: c }, { ...correction, currency: 'USD' },
    { ...correction, reportPeriodEnd: '2025-09-30' }, { ...correction, assetScope: 'all-securities' }]) {
    assert.equal(read(q(), [report, revised]).status, 'available');
    const result = read(q2, [report, revised]);
    assert.equal(result.status, 'missing');
    assert.equal(result.row, null);
    assert.deepEqual(result.history.map(r => r.revision), ['v2', 'v1']);
  }
});

test('invalid mixed/duplicate identities, weights, malformed chronology/provenance and bounds reject', () => {
  for (const invalidReport of [
    { ...report, holdings: [stock, { ...stock, asset: 'stock' }] },
    { ...report, holdings: [{ ...stock, market: 'NASDAQ' }] },
    { ...report, holdings: [{ ...stock, asset: 'bond' }] },
    { ...report, holdings: [{ ...stock, weight: '101' }] },
    { ...report, unit: 'fraction', holdings: [{ ...stock, weight: '1.1' }] },
    { ...report, holdings: [{ ...stock, weight: 5 }] },
    { ...report, holdings: [{ ...stock, weight: '-5' }] },
    { ...report, holdings: [{ ...stock, locator: '' }] },
    { ...report, disclosedOn: '2025-12-30' }, { ...report, retrievedAt: '2026-01-13T00:00:00Z' },
    { ...report, coverage: 'all' }, { ...report, currency: null }, { ...report, source: 'a'.repeat(1025) }, { ...report, extra: true },
    { ...report, holdings: new Array(1) }, null
  ]) assert.throws(() => read(q(), [invalidReport]), invalid);
  assert.throws(() => read(q(a, period, '2025-12-30'), [report]), invalid);
  assert.throws(() => read(q(), new Array(65).fill(report)), invalid);
  assert.throws(() => read(q(), [{ ...report, holdings: new Array(4097).fill(stock) }]), invalid);
  const maxRows = Array.from({ length: 4096 }, (_, i) => ({ ...stock, security: `S${i}.NYSE` }));
  assert.throws(() => read(q(), [{ ...report, holdings: maxRows },
    { ...report, reportId: 'one-more', holdings: [zero] }]), invalid);
});
