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

test('major China index route is a public contract, not authorization or a market-wide feed', async () => {
  const { majorIndexOwnerContracts } = await import('../src/index.mts');
  const route = findRoute('主要A股指数快照能力').route;
  assert.equal(route.entry, 'owner-contract-only');
  assert.equal(route.liveInDataPackage, false);
  assert.equal(route.permission, 'wind-index-owner-entitlement-unverified');
  assert.deepEqual(majorIndexOwnerContracts.map(({id, indexCode, exchange, name}) => [id, indexCode, exchange, name]), [
    ['sse-composite', '000001', 'SSE', '上证综合指数'],
    ['szse-component', '399001', 'SZSE', '深证成指'],
    ['chinext', '399006', 'SZSE', '创业板指']
  ]);
  for (const c of majorIndexOwnerContracts) {
    assert.equal(c.audience, 'owner-only');
    assert.equal(c.entitlement, 'unknown-until-provider-read');
    assert.equal(c.mode, 'contract-only');
    assert.equal(c.endpoint, csi300OwnerContract.endpoint);
    assert.equal(c.params.name, csi300OwnerContract.params.name);
    assert.equal(c.params.arguments.indexes, csi300OwnerContract.params.arguments.indexes);
    assert.equal(c.params.arguments.windcode, c.name);
    assert.match(c.identitySource, /^https:\/\/www\.(sse\.com\.cn|cnindex\.com\.cn)\//);
  }
  for (const q of ['今天A股全市场成交额', '今天A股全市场涨跌家数']) {
    assert.equal(findRoute(q).status, 'unsupported');
    assert.equal(findRoute(q).guidance.observation, null);
  }
});

test('each bound index preserves its own independently confirmed evidence and venue, without aggregation', async () => {
  const { majorIndexOwnerContracts, inspectMajorIndexSnapshot } = await import('../src/index.mts');
  // No provider response or quote: distinct synthetic values test the identity boundary.
  const { windCode, schema, ...rest } = sample;
  const input = { ...rest, schema: 'wind-major-index-snapshot@1', session: 'intraday',
    observationTime: '14:00:00', dayChange: { unit: 'percent', value: '-1.25' } };
  for (const [i, c] of majorIndexOwnerContracts.entries()) {
    const x = { ...input, indexCode: c.indexCode, exchange: c.exchange, level: String(1234 + i) };
    const r = inspectMajorIndexSnapshot(c.id, day, cutoff, x);
    assert.equal(r.status, 'sample-only');
    assert.equal(r.indexId, c.id); assert.equal(r.indexCode, c.indexCode); assert.equal(r.exchange, c.exchange);
    assert.equal(r.coverage, c.scope); assert.equal(r.venueScope, c.venueScope);
    assert.equal(r.identitySource, c.identitySource);
    assert.equal(r.level, x.level); assert.equal(r.observedAt, `${day}T14:00:00+08:00`);
    assert.equal(r.session, 'intraday'); assert.equal(r.retrievedAt, cutoff);
    assert.deepEqual(r.dayChange, x.dayChange);
    assert.equal(r.publishedAt, null); assert.equal(r.allMarketBreadth, null); assert.equal(r.allMarketTurnover, null);
    for (const other of majorIndexOwnerContracts.filter((v) => v.id !== c.id)) {
      const wrong = inspectMajorIndexSnapshot(other.id, day, cutoff, x);
      assert.equal(wrong.reason, 'unconfirmed-index'); assert.equal(wrong.level, null);
    }
    for (const patch of [{ exchange: c.exchange === 'SSE' ? 'SZSE' : 'SSE' },
      { indexCode: '510300' }, { identity: 'request-only' }]) {
      const wrong = inspectMajorIndexSnapshot(c.id, day, cutoff, {...x, ...patch});
      assert.equal(wrong.reason, 'unconfirmed-index'); assert.equal(wrong.level, null);
    }
  }
  assert.throws(() => inspectMajorIndexSnapshot('total-market', day, cutoff), { code: 'FUND_DATA_INVALID_CONTRACT' });
});

test('major index missing, wrong source/unit, time and stale value fail independently of other indices', async () => {
  const { inspectMajorIndexSnapshot } = await import('../src/index.mts');
  const { windCode, schema, ...rest } = sample;
  const x = { ...rest, schema: 'wind-major-index-snapshot@1', indexCode: '399006', exchange: 'SZSE' };
  const read = (patch) => inspectMajorIndexSnapshot('chinext', day, cutoff, { ...x, ...patch });
  assert.equal(inspectMajorIndexSnapshot('chinext', day, cutoff).reason, 'no-index-read');
  for (const status of ['forbidden', 'missing', 'unavailable']) {
    const r = inspectMajorIndexSnapshot('chinext', day, cutoff, { status });
    assert.equal(r.reason, status); assert.equal(r.level, null);
  }
  for (const [patch, reason] of [[{ level: null }, 'missing-index-level'],
    [{ observedOn: '2024-12-31' }, 'different-trading-day'],
    [{ retrievedAt: '2025-01-02T07:11:00Z' }, 'not-known-at-cutoff'],
    [{ level: '1000000' }, 'unverified-level-scale']]) {
    const r = read(patch); assert.equal(r.status, 'unavailable'); assert.equal(r.reason, reason); assert.equal(r.level, null);
  }
  assert.equal(inspectMajorIndexSnapshot('chinext', '2025-01-03', '2025-01-02T15:59:59Z').reason, 'future-session');
  for (const patch of [{ source: 'fund_data/get_fund_kline' }, { unit: 'CNY' },
    { schema: 'wind-csi300-snapshot@1' }, { observedOn: '2025-02-30' },
    { observationTime: '26:00:00' }, { retrievedAt: '2025-01-02T06:59:59Z' },
    { dayChange: { unit: 'ratio', value: '0.01' } }, { level: '0' }]) {
    assert.throws(() => read(patch), { code: 'FUND_DATA_INVALID_CONTRACT' });
  }
  assert.equal(read({}).session, 'unknown');
  assert.equal(read({}).dayChange, null);
  assert.deepEqual(read({ dayChange: { unit: 'percent', value: '0' } }).dayChange, { unit: 'percent', value: '0' });
});

test('breadth route describes only confirmed index constituents, not a public data source', async () => {
  const { indexBreadthOwnerContracts } = await import('../src/index.mts');
  const route = findRoute('指数成分涨跌家数查询能力').route;
  assert.equal(route.entry, 'owner-contract-only');
  assert.equal(route.liveInDataPackage, false);
  assert.equal(route.permission, 'wind-index-owner-entitlement-unverified');
  assert.deepEqual(indexBreadthOwnerContracts.map(x => x.id), ['csi300', 'sse-composite', 'szse-component', 'chinext']);
  for (const x of indexBreadthOwnerContracts) {
    assert.equal(x.audience, 'owner-only');
    assert.equal(x.entitlement, 'unknown-until-provider-read');
    assert.equal(x.constituentScope, 'index-constituents');
    assert.equal(x.params.arguments.indexes, '最新交易日,交易时间,交易状态,上涨家数,下跌家数,平盘家数');
    assert.equal(x.params.arguments.windcode, x.requestIdentity);
  }
  for (const q of ['今天A股全市场成交额', '今天A股全市场涨跌家数']) {
    assert.equal(findRoute(q).status, 'unsupported');
  }
});

test('breadth uses each confirmed index independently; zero and missing are different', async () => {
  const { inspectIndexBreadth } = await import('../src/index.mts');
  const x = { schema: 'wind-index-breadth@1', source: 'index_data/get_index_price_indicators',
    identity: 'response-confirmed', provenance: 'synthetic', unit: 'constituents',
    constituentScope: 'index-constituents', observedOn: day, observationTime: '14:00:00',
    retrievedAt: cutoff, session: 'intraday', advancing: 0, declining: 20, unchanged: null };
  const identities = [
    ['csi300', { windCode: '000300.SH' }],
    ['sse-composite', { indexCode: '000001', exchange: 'SSE' }],
    ['szse-component', { indexCode: '399001', exchange: 'SZSE' }],
    ['chinext', { indexCode: '399006', exchange: 'SZSE' }]
  ];
  for (const [id, identity] of identities) {
    const row = { ...x, ...identity };
    const r = inspectIndexBreadth(id, day, cutoff, row);
    assert.equal(r.status, 'sample-only');
    assert.equal(r.indexId, id); assert.equal(r.advancing, 0);
    assert.equal(r.declining, 20); assert.equal(r.unchanged, null);
    assert.equal(r.allCountsReported, false); assert.equal(r.session, 'intraday');
    assert.equal(r.publishedAt, null); assert.equal(r.allMarketBreadth, null);
    assert.equal(r.allMarketTurnover, null); assert.equal(r.level, undefined);
    const full = inspectIndexBreadth(id, day, cutoff, { ...row, unchanged: 0 });
    assert.equal(full.allCountsReported, true);
    for (const [other] of identities.filter(([k]) => k !== id)) {
      assert.equal(inspectIndexBreadth(other, day, cutoff, row).reason, 'unconfirmed-index');
    }
  }
});

test('breadth rejects stale or unconfirmed evidence and invalid count or scope, without fallbacks', async () => {
  const { inspectIndexBreadth } = await import('../src/index.mts');
  const x = { schema: 'wind-index-breadth@1', source: 'index_data/get_index_price_indicators',
    identity: 'response-confirmed', provenance: 'synthetic', unit: 'constituents',
    constituentScope: 'index-constituents', observedOn: day, observationTime: '14:00:00',
    retrievedAt: cutoff, session: 'unknown', advancing: 25, declining: 0, unchanged: 1,
    indexCode: '399006', exchange: 'SZSE' };
  const read = patch => inspectIndexBreadth('chinext', day, cutoff, { ...x, ...patch });
  assert.equal(inspectIndexBreadth('chinext', day, cutoff).reason, 'no-index-read');
  for (const status of ['forbidden', 'missing', 'unavailable']) {
    assert.equal(inspectIndexBreadth('chinext', day, cutoff, { status }).reason, status);
  }
  for (const [patch, reason] of [
    [{ advancing: null, declining: null, unchanged: null }, 'missing-index-breadth'],
    [{ observedOn: '2024-12-31' }, 'different-trading-day'],
    [{ retrievedAt: '2025-01-02T07:11:00Z' }, 'not-known-at-cutoff'],
    [{ identity: 'request-only' }, 'unconfirmed-index'], [{ exchange: 'SSE' }, 'unconfirmed-index']
  ]) {
    const r = read(patch); assert.equal(r.status, 'unavailable');
    assert.equal(r.reason, reason); assert.equal(r.advancing, null);
  }
  for (const patch of [
    { advancing: -1 }, { advancing: '25' }, { declining: 0.5 }, { unchanged: undefined },
    { advancing: Number.MAX_SAFE_INTEGER + 1 }, { unit: 'percent' },
    { constituentScope: 'all-A-shares' }, { source: 'fund_data/get_fund_kline' },
    { observationTime: '26:00:00' }, { retrievedAt: '2025-01-02T05:59:59Z' }
  ]) assert.throws(() => read(patch), { code: 'FUND_DATA_INVALID_CONTRACT' });
  assert.equal(inspectIndexBreadth('chinext', '2025-01-03', '2025-01-02T15:59:59Z').reason, 'future-session');
  assert.equal(read({}).session, 'unknown');
  const mixed = { ...x, windCode: '000300.SH' };
  assert.equal(inspectIndexBreadth('csi300', day, cutoff, mixed).reason, 'unconfirmed-index');
  assert.equal(inspectIndexBreadth('chinext', day, cutoff, mixed).reason, 'unconfirmed-index');
});
