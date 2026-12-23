import test from 'node:test';
import assert from 'node:assert/strict';
import { csi300OwnerContract, inspectCsi300Snapshot } from '../src/index.mts';
import { findRoute } from '../src/source-guide.mts';

const day = '2025-01-02', cutoff = '2025-01-02T07:10:00Z';
const sample = { schema: 'wind-csi300-snapshot@1', source: 'index_data/get_index_price_indicators',
  windCode: '000300.SH', identity: 'response-confirmed', provenance: 'synthetic',
  unit: 'index-points', observedOn: day, observationTime: '15:00:00', retrievedAt: cutoff,
  session: 'unknown', level: '1234.56' };
const read = (patch) => inspectCsi300Snapshot(day, cutoff, { ...sample, ...patch });

test('discovery is specifically an owner-only contract and not a connector claim', () => {
  assert.equal(findRoute('沪深300指数快照能力').route.entry, 'owner-contract-only');
  assert.equal(findRoute('今天A股全市场成交额').status, 'unsupported');
  assert.equal(csi300OwnerContract.domain, 'index_data');
  assert.equal(csi300OwnerContract.audience, 'owner-only');
  assert.equal(csi300OwnerContract.method, 'tools/call');
  assert.equal(csi300OwnerContract.endpoint, 'https://mcp.wind.com.cn/vserver_index_data/mcp/');
  assert.deepEqual(csi300OwnerContract.params, { name: 'get_index_price_indicators',
    arguments: { windcode: '000300.SH', indexes: '最新交易日,交易时间,交易状态,最新成交价,前收盘价,涨跌幅' } });
  assert.equal(csi300OwnerContract.entitlement, 'unknown-until-provider-read');
});
test('a same-session synthetic index stays synthetic; no false close or full-market totals', () => {
  const r = read({});
  assert.equal(r.status, 'sample-only'); assert.equal(r.level, '1234.56');
  assert.equal(r.observedAt, '2025-01-02T15:00:00+08:00');
  assert.equal(r.dayChange, null); assert.equal(r.publishedAt, null); assert.equal(r.session, 'unknown');
  assert.equal(r.coverage, 'CSI-300-index'); assert.equal(r.unit, 'index-points');
  assert.equal(r.allMarketBreadth, null); assert.equal(r.allMarketTurnover, null);
  // Synthetic input exercises the host-projection branch; NOT a provider run.
  assert.equal(read({ provenance: 'owner-read', session: 'intraday' }).status, 'available');
});
test('unknown entitlement, explicit denial, absent row or absent metric never becomes zero', () => {
  assert.equal(inspectCsi300Snapshot(day, cutoff).reason, 'no-index-read');
  for (const status of ['forbidden', 'missing', 'unavailable']) {
    const r = inspectCsi300Snapshot(day, cutoff, { status });
    assert.equal(r.reason, status); assert.equal(r.level, null);
  }
  assert.equal(read({ level: null }).reason, 'missing-index-level');
});
test('late collection, older trading day, a future session and timezone rollover', () => {
  assert.equal(read({ retrievedAt: '2025-01-02T07:11:00Z' }).reason, 'not-known-at-cutoff');
  assert.equal(read({ observedOn: '2024-12-31' }).reason, 'different-trading-day');
  assert.equal(inspectCsi300Snapshot('2025-01-03', '2025-01-02T15:59:59Z').reason, 'future-session');
  const afterMidnight = inspectCsi300Snapshot('2025-01-03', '2025-01-02T16:00:00Z', sample);
  assert.equal(afterMidnight.reason, 'different-trading-day'); assert.equal(afterMidnight.level, null);
});
test('unknown or ETF identity, adjusted price, invalid clock, impossible order and negative values', () => {
  for (const patch of [{ windCode: '510300.SH' }, { identity: 'request-only' }])
    assert.equal(read(patch).reason, 'unconfirmed-index');
  for (const patch of [{ source: 'fund_data/get_fund_kline' }, { unit: 'CNY' },
    { observedOn: '2025-02-30' }, { observationTime: '26:00:00' },
    { retrievedAt: '2025-01-02T06:59:59Z' }, { retrievedAt: 'not-a-date' },
    { level: '-5' }, { level: '' }, { level: '0' }])
    assert.throws(() => read(patch), { code: 'FUND_DATA_INVALID_CONTRACT' });
});

test('only an explicitly percent-labelled daily change can accompany a confirmed level', () => {
  for (const value of ['-1.25', '0', '2.50']) {
    const change = { unit: 'percent', value };
    const r = read({ dayChange: change });
    assert.deepEqual(r.dayChange, change);
    assert.equal(r.status, 'sample-only');
  }
  for (const dayChange of [{ unit: 'ratio', value: '0.03' }, { unit: 'percent', value: '-101' },
    { unit: 'percent', value: '3%' }])
    assert.throws(() => read({ dayChange }), { code: 'FUND_DATA_INVALID_CONTRACT' });
});

test('implausible CSI 300 scale is quarantined, not a very large quote', () => {
  for (const level of ['0.000000000001', '0.999', '1000000', '999999999999.99']) {
    const r = read({ level, provenance: 'owner-read' });
    assert.equal(r.status, 'unavailable');
    assert.equal(r.reason, 'unverified-level-scale');
    assert.equal(r.level, null);
  }
  for (const level of ['1', '2345.678', '999999.999999999999'])
    assert.equal(read({ level }).status, 'sample-only');
  assert.throws(() => read({ level: '1000000000000' }), { code: 'FUND_DATA_INVALID_CONTRACT' });
});
