// Request metadata only: no transport, credentials, persistence or model forwarding.
import { asiaDay, decimalPattern, fundDay } from './fund-observation.mts';
import { check } from './research-profile.mts';

export const csi300OwnerContract = {
  issuer: 'Wind', domain: 'index_data', audience: 'owner-only',
  entitlement: 'unknown-until-provider-read', mode: 'contract-only',
  endpoint: 'https://mcp.wind.com.cn/vserver_index_data/mcp/',
  method: 'tools/call',
  params: { name: 'get_index_price_indicators',
    arguments: { windcode: '000300.SH', indexes: '最新交易日,交易时间,交易状态,最新成交价,前收盘价,涨跌幅' } },
  scope: 'CSI-300-index', timeZone: 'Asia/Shanghai', unit: 'index-points'
} as const;

// Local HOST projection, NOT a guess at a Wind response envelope. Only use a same-index
// response with confirmed identity, units and time. Do not infer "closed" from wall time.
export type WindCsi300Evidence = Readonly<{
  schema: 'wind-csi300-snapshot@1'; source: 'index_data/get_index_price_indicators';
  windCode: '000300.SH'; identity: 'response-confirmed' | 'request-only';
  provenance: 'owner-read' | 'synthetic'; unit: 'index-points';
  observedOn: string; observationTime: string; retrievedAt: string;
  session: 'intraday' | 'closed' | 'unknown'; level: string | null;
  // Optional; include only when the provider actually identifies this field as percent, not a ratio.
  dayChange?: Readonly<{ unit: 'percent'; value: string }> | null;
}>;

function utc(t: unknown): asserts t is string {
  check(typeof t === 'string' && fundDay(t.slice(0, 10)) &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(t));
}

export function inspectCsi300Snapshot(
  on: string, knownAt: string, input?: WindCsi300Evidence | { status: 'forbidden' | 'missing' | 'unavailable' }
) {
  check(fundDay(on));
  utc(knownAt);
  const scope = { requestedOn: on, knownAt, windCode: '000300.SH', coverage: 'CSI-300-index',
    venueScope: 'Shanghai-and-Shenzhen-index-constituents', unit: 'index-points',
    timeZone: 'Asia/Shanghai', publishedAt: null, allMarketBreadth: null,
    allMarketTurnover: null } as const;
  // Trading time does not prove publication time. No other audience, host, or metric is a fallback.
  const absent = (reason: string) => ({ ...scope, status: 'unavailable' as const, reason,
    level: null, dayChange: null, observedAt: null, session: null, retrievedAt: null });
  if (on > asiaDay(Date.parse(knownAt))) return absent('future-session');
  if (!input) return absent('no-index-read');
  if ('status' in input) {
    check(['forbidden', 'missing', 'unavailable'].includes(input.status));
    return absent(input.status);
  }
  check(input.schema === 'wind-csi300-snapshot@1' && input.source === 'index_data/get_index_price_indicators' &&
    input.unit === 'index-points' && (input.provenance === 'owner-read' || input.provenance === 'synthetic'));
  if (input.windCode !== '000300.SH' || input.identity !== 'response-confirmed')
    return absent('unconfirmed-index');
  check(fundDay(input.observedOn) && typeof input.observationTime === 'string' &&
    /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(input.observationTime) &&
    ['intraday', 'closed', 'unknown'].includes(input.session));
  utc(input.retrievedAt);
  const observedAt = input.observedOn + 'T' + input.observationTime + '+08:00';
  check(Date.parse(observedAt) <= Date.parse(input.retrievedAt));
  if (Date.parse(input.retrievedAt) > Date.parse(knownAt)) return absent('not-known-at-cutoff');
  if (input.observedOn !== on) return absent('different-trading-day');
  if (input.level === null) return absent('missing-index-level');
  check(typeof input.level === 'string' && decimalPattern.test(input.level) && Number(input.level) > 0);
  // CSI 300 started at 1,000 points. This deliberately wide 1/1000x–1000x
  // operator band catches scale mix-ups, not an exchange limit or proof of truth.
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
