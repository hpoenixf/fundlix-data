// Request metadata only: no transport, credentials, persistence or model forwarding.
import { asiaDay, decimalPattern, fundDay } from './fund-observation.mts';
import { check } from './research-profile.mts';

const endpoint = 'https://mcp.wind.com.cn/vserver_index_data/mcp/';
const indexes = '最新交易日,交易时间,交易状态,最新成交价,前收盘价,涨跌幅';

export const csi300OwnerContract = {
  issuer: 'Wind', domain: 'index_data', audience: 'owner-only',
  entitlement: 'unknown-until-provider-read', mode: 'contract-only',
  endpoint,
  method: 'tools/call',
  params: { name: 'get_index_price_indicators',
    arguments: { windcode: '000300.SH', indexes } },
  scope: 'CSI-300-index', timeZone: 'Asia/Shanghai', unit: 'index-points'
} as const;

// Official exchange/index-provider identities. The Wind contract accepts names or
// confirmed codes; use the authorities' names rather than guessing Wind suffixes.
const majorIndexIdentities = [
  {
    id: 'sse-composite', indexCode: '000001', exchange: 'SSE', name: '上证综合指数',
    scope: 'SSE-composite-index', venueScope: 'SSE-eligible-stocks-and-depositary-receipts',
    identitySource: 'https://www.sse.com.cn/market/sseindex/indexlist/index.shtml'
  },
  {
    id: 'szse-component', indexCode: '399001', exchange: 'SZSE', name: '深证成指',
    scope: 'SZSE-component-index', venueScope: 'SZSE-component-index-constituents',
    identitySource: 'https://www.cnindex.com.cn/zh_indices/sese/scale/index.html?act_menu=0&index_type=100'
  },
  {
    id: 'chinext', indexCode: '399006', exchange: 'SZSE', name: '创业板指',
    scope: 'ChiNext-index', venueScope: 'ChiNext-index-constituents',
    identitySource: 'https://www.cnindex.com.cn/zh_indices/sese/scale/index.html?act_menu=0&index_type=100'
  }
] as const;
export type MajorIndexId = typeof majorIndexIdentities[number]['id'];

export const majorIndexOwnerContracts = majorIndexIdentities.map((identity) => ({
  ...identity,
  issuer: 'Wind', domain: 'index_data', audience: 'owner-only',
  entitlement: 'unknown-until-provider-read', mode: 'contract-only', endpoint,
  method: 'tools/call',
  params: { name: 'get_index_price_indicators', arguments: { windcode: identity.name, indexes } },
  timeZone: 'Asia/Shanghai', unit: 'index-points'
} as const));

// Local HOST projection, NOT a guess at a Wind response envelope. Only use a same-index
// response with confirmed identity, units and time. Do not infer "closed" from wall time.
type IndexReadFields = Readonly<{
  source: 'index_data/get_index_price_indicators'; identity: 'response-confirmed' | 'request-only';
  provenance: 'owner-read' | 'synthetic';
  observedOn: string; observationTime: string; retrievedAt: string;
  session: 'intraday' | 'closed' | 'unknown';
}>;
type SnapshotFields = IndexReadFields & Readonly<{
  unit: 'index-points'; level: string | null;
  // Optional; include only when the provider actually identifies this field as percent, not a ratio.
  dayChange?: Readonly<{ unit: 'percent'; value: string }> | null;
}>;
export type WindCsi300Evidence = Readonly<{
  schema: 'wind-csi300-snapshot@1'; windCode: '000300.SH';
}> & SnapshotFields;

export type WindMajorIndexEvidence = Readonly<{
  schema: 'wind-major-index-snapshot@1'; indexCode: string; exchange: 'SSE' | 'SZSE';
}> & SnapshotFields;

type UnavailableRead = Readonly<{ status: 'forbidden' | 'missing' | 'unavailable' }>;

function utc(t: unknown): asserts t is string {
  check(typeof t === 'string' && fundDay(t.slice(0, 10)) &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(t));
}

// Shared evidence validation: independently usable for price and breadth.
function readBoundIndex<E extends IndexReadFields & { schema: string }>(
  on: string, knownAt: string, expectedSchema: E['schema'],
  validateScope: (row: E) => boolean, matchesIdentity: (row: E) => boolean, input?: E | UnavailableRead
) {
  check(fundDay(on));
  utc(knownAt);
  const absent = (reason: string) => ({ reason } as const);
  if (on > asiaDay(Date.parse(knownAt))) return absent('future-session');
  if (!input) return absent('no-index-read');
  if ('status' in input) {
    check(['forbidden', 'missing', 'unavailable'].includes(input.status));
    return absent(input.status);
  }
  check(input.schema === expectedSchema && input.source === 'index_data/get_index_price_indicators' &&
    validateScope(input) && (input.provenance === 'owner-read' || input.provenance === 'synthetic'));
  if (input.identity !== 'response-confirmed' || !matchesIdentity(input)) return absent('unconfirmed-index');
  check(fundDay(input.observedOn) && typeof input.observationTime === 'string' &&
    /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(input.observationTime) &&
    ['intraday', 'closed', 'unknown'].includes(input.session));
  utc(input.retrievedAt);
  const observedAt = input.observedOn + 'T' + input.observationTime + '+08:00';
  check(Date.parse(observedAt) <= Date.parse(input.retrievedAt));
  if (Date.parse(input.retrievedAt) > Date.parse(knownAt)) return absent('not-known-at-cutoff');
  if (input.observedOn !== on) return absent('different-trading-day');
  return { input, observedAt } as const;
}

function inspectBoundIndex<const S extends object, E extends SnapshotFields & { schema: string }>(
  scope: S, on: string, knownAt: string, expectedSchema: E['schema'],
  matchesIdentity: (row: E) => boolean, evidence?: E | UnavailableRead
) {
  // Trading time does not prove publication time. No other audience, host, or metric is a fallback.
  const absent = (reason: string) => ({ ...scope, status: 'unavailable' as const, reason,
    level: null, dayChange: null, observedAt: null, session: null, retrievedAt: null });
  const bound = readBoundIndex(on, knownAt, expectedSchema, (row: E) => row.unit === 'index-points', matchesIdentity, evidence);
  if ('reason' in bound) return absent(bound.reason);
  const { input, observedAt } = bound;
  if (input.level === null) return absent('missing-index-level');
  check(typeof input.level === 'string' && decimalPattern.test(input.level) && Number(input.level) > 0);
  // A deliberately wide guard catches scale mix-ups, not an exchange limit or proof of truth.
  const wholePoints = Number(input.level.split('.')[0]);
  if (wholePoints < 1 || wholePoints >= 1_000_000) return absent('unverified-level-scale');
  const change = input.dayChange ?? null;
  if (change !== null) {
    check(change.unit === 'percent' && typeof change.value === 'string' &&
      /^-?(?:0|[1-9]\d{0,11})(?:\.\d{1,12})?$/.test(change.value) && Number(change.value) >= -100);
  }
  return { ...scope, status: input.provenance === 'synthetic' ? 'sample-only' : 'available',
    provenance: input.provenance, source: input.source, observedAt, retrievedAt: input.retrievedAt,
    level: input.level, dayChange: change === null ? null : { unit: 'percent' as const, value: change.value },
    session: input.session } as const;
}

export function inspectCsi300Snapshot(on: string, knownAt: string, input?: WindCsi300Evidence | UnavailableRead) {
  const scope = { requestedOn: on, knownAt, windCode: '000300.SH', coverage: 'CSI-300-index',
    venueScope: 'Shanghai-and-Shenzhen-index-constituents', unit: 'index-points',
    timeZone: 'Asia/Shanghai', publishedAt: null, allMarketBreadth: null,
    allMarketTurnover: null } as const;
  return inspectBoundIndex(scope, on, knownAt, 'wind-csi300-snapshot@1',
    (row: WindCsi300Evidence) => row.windCode === '000300.SH', input);
}

export function inspectMajorIndexSnapshot(
  id: MajorIndexId, on: string, knownAt: string, input?: WindMajorIndexEvidence | UnavailableRead
) {
  const spec = majorIndexIdentities.find((identity) => identity.id === id);
  check(spec !== undefined);
  const scope = { requestedOn: on, knownAt, indexId: spec.id, indexCode: spec.indexCode,
    exchange: spec.exchange, coverage: spec.scope, venueScope: spec.venueScope,
    identitySource: spec.identitySource, unit: 'index-points', timeZone: 'Asia/Shanghai',
    publishedAt: null, allMarketBreadth: null, allMarketTurnover: null } as const;
  return inspectBoundIndex(scope, on, knownAt, 'wind-major-index-snapshot@1',
    (row: WindMajorIndexEvidence) => row.indexCode === spec.indexCode && row.exchange === spec.exchange, input);
}

// The documented Wind counts are for the queried index, never an all-market universe.
const breadthIndexes = '最新交易日,交易时间,交易状态,上涨家数,下跌家数,平盘家数';
export type IndexBreadthId = 'csi300' | MajorIndexId;
export const indexBreadthOwnerContracts = [
  { id: 'csi300', coverage: csi300OwnerContract.scope, venueScope: 'Shanghai-and-Shenzhen-index-constituents',
    requestIdentity: csi300OwnerContract.params.arguments.windcode },
  ...majorIndexIdentities.map(spec => ({ id: spec.id, coverage: spec.scope, venueScope: spec.venueScope,
    requestIdentity: spec.name }))
].map(spec => ({
  ...spec, issuer: 'Wind', domain: 'index_data', audience: 'owner-only',
  entitlement: 'unknown-until-provider-read', mode: 'contract-only', endpoint, method: 'tools/call',
  params: { name: 'get_index_price_indicators', arguments: { windcode: spec.requestIdentity, indexes: breadthIndexes } },
  constituentScope: 'index-constituents', unit: 'constituents', timeZone: 'Asia/Shanghai'
} as const));

export type WindIndexBreadthEvidence = IndexReadFields & Readonly<{
  schema: 'wind-index-breadth@1'; unit: 'constituents'; constituentScope: 'index-constituents';
  advancing: number | null; declining: number | null; unchanged: number | null;
}> & (Readonly<{ windCode: '000300.SH'; indexCode?: never; exchange?: never }> | Readonly<{ windCode?: never; indexCode: string; exchange: 'SSE' | 'SZSE' }>);

export function inspectIndexBreadth(id: IndexBreadthId, on: string, knownAt: string, evidence?: WindIndexBreadthEvidence | UnavailableRead) {
  const spec = majorIndexIdentities.find(x => x.id === id);
  check(id === 'csi300' || spec !== undefined);
  const scope = {
    requestedOn: on, knownAt, indexId: id, coverage: spec?.scope ?? csi300OwnerContract.scope,
    venueScope: spec?.venueScope ?? 'Shanghai-and-Shenzhen-index-constituents',
    constituentScope: 'index-constituents', unit: 'constituents', timeZone: 'Asia/Shanghai',
    publishedAt: null, allMarketBreadth: null, allMarketTurnover: null
  } as const;
  const absent = (reason: string) => ({ ...scope, status: 'unavailable' as const, reason,
    advancing: null, declining: null, unchanged: null, allCountsReported: false,
    observedAt: null, retrievedAt: null, session: null });
  const bound = readBoundIndex(on, knownAt, 'wind-index-breadth@1',
    (row: WindIndexBreadthEvidence) => row.unit === 'constituents' && row.constituentScope === 'index-constituents',
    row => spec === undefined
      ? row.windCode === '000300.SH' && !('indexCode' in row) && !('exchange' in row)
      : !('windCode' in row) && row.indexCode === spec.indexCode && row.exchange === spec.exchange,
    evidence);
  if ('reason' in bound) return absent(bound.reason);
  const { input, observedAt } = bound;
  const { advancing, declining, unchanged } = input;
  const counts = [advancing, declining, unchanged];
  for (const count of counts) check(count === null || (Number.isSafeInteger(count) && count >= 0));
  if (counts.every(count => count === null)) return absent('missing-index-breadth');
  // Do not infer a missing count, sum a market, or treat a classified count as membership size.
  return { ...scope, status: input.provenance === 'synthetic' ? 'sample-only' : 'available',
    provenance: input.provenance, source: input.source, observedAt, retrievedAt: input.retrievedAt,
    advancing, declining, unchanged, allCountsReported: counts.every(count => count !== null), session: input.session } as const;
}
