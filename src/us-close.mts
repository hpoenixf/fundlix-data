import { scaled, compareDecimals, validateTolerance } from './decimal.mts';
import { FundDataError } from './errors.mts';
import { object } from './input.mts';
import { decimalPattern, fundDay } from './fund-observation.mts';
import {
  dated,
  failure,
  hasKey,
  referenceGet,
  requireDay,
  type KeyOptions,
  type ReferenceOptions,
  type Parsed
} from './reference-http.mts';

const listings = { IBM: 'XNYS', SPY: 'ARCX', IVV: 'ARCX', VOO: 'ARCX', QQQ: 'XNAS' } as const;
export type UsSymbol = keyof typeof listings;
export type CloseProvider = 'alphavantage' | 'twelvedata';
function validate(symbol: UsSymbol, on: string) {
  requireDay(on);
  if (on === '9999-12-31') throw new FundDataError('FUND_DATA_INVALID_RANGE');
  if (typeof symbol !== 'string' || !Object.hasOwn(listings, symbol))
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
}
// A date identifies a bar, not its finalization. These historical readers expose
// no finalization timestamp; only a prior New York calendar day is eligible.
const eastern = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });
function notHistorical(on: string) {
  return on >= eastern.format(new Date());
}
function historicalOnly(on: string) {
  return { ...dated(on, failure('missing')), retrievedAt: null, reason: 'historical-only' as const };
}
function price(value: unknown): Parsed {
  if (typeof value !== 'string' || !decimalPattern.test(value) || scaled(value) <= 0n)
    return failure('invalid-response');
  return { status: 'available', value };
}
function alpha(body: Record<string, unknown>, symbol: UsSymbol, on: string): Parsed {
  const message = body.Information ?? body.Note;
  if (typeof message === 'string')
    return failure(
      /rate limit|call frequency|requests per day/i.test(message) ? 'rate-limited' : 'forbidden'
    );
  if (body['Error Message']) return failure('invalid-response');
  const meta = body['Meta Data'],
    rows = body['Time Series (Daily)'];
  if (
    !object(meta) ||
    meta['2. Symbol'] !== symbol ||
    (meta['5. Time Zone'] !== 'US/Eastern' && meta['5. Time Zone'] !== 'America/New_York') ||
    !object(rows)
  )
    return failure('invalid-response');
  const dates = Object.keys(rows);
  if (dates.length > 100 || !dates.every(fundDay)) return failure('invalid-response');
  if (!Object.hasOwn(rows, on)) return failure('missing');
  const row = rows[on];
  return object(row) ? price(row['4. close']) : failure('invalid-response');
}
function twelve(body: Record<string, unknown>, symbol: UsSymbol, on: string): Parsed {
  if (body.status === 'error') {
    if (
      body.code === 400 &&
      typeof body.message === 'string' &&
      /no data is available/i.test(body.message)
    )
      return failure('missing');
    if (body.code === 429) return failure('rate-limited');
    if (body.code === 401 || body.code === 403) return failure('forbidden');
    return failure('unavailable');
  }
  const { meta, values } = body;
  if (
    body.status !== 'ok' ||
    !object(meta) ||
    meta.symbol !== symbol ||
    meta.currency !== 'USD' ||
    meta.interval !== '1day' ||
    meta.exchange_timezone !== 'America/New_York' ||
    meta.mic_code !== listings[symbol] ||
    !Array.isArray(values) ||
    values.length > 1
  )
    return failure('invalid-response');
  if (!values.length) return failure('missing');
  const row = values[0];
  return object(row) && row.datetime === on ? price(row.close) : failure('invalid-response');
}
export async function readUsClose(
  provider: CloseProvider,
  symbol: UsSymbol,
  on: string,
  options: KeyOptions = {}
) {
  validate(symbol, on);
  if (provider !== 'alphavantage' && provider !== 'twelvedata')
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  const av = provider === 'alphavantage';
  const base = {
    provider,
    symbol,
    currency: 'USD',
    basis: 'close-unadjusted',
    timezone: 'America/New_York',
    source: av
      ? 'https://www.alphavantage.co/documentation/#daily'
      : 'https://twelvedata.com/docs#time-series',
    window: av ? 'latest-100-sessions' : 'requested-day'
  } as const;
  if (notHistorical(on)) return { ...base, ...historicalOnly(on) };
  const key = options.apiKey;
  if (!hasKey(key)) return { ...base, ...dated(on, failure('forbidden')) };
  const url = new URL(
    av ? 'https://www.alphavantage.co/query' : 'https://api.twelvedata.com/time_series'
  );
  url.search = av
    ? new URLSearchParams({
        function: 'TIME_SERIES_DAILY',
        symbol,
        outputsize: 'compact',
        apikey: key
      }).toString()
    : new URLSearchParams({
        symbol,
        interval: '1day',
        start_date: on,
        // The daily endpoint excludes midnight at the end boundary.
        end_date: new Date(Date.parse(on + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10),
        adjust: 'none'
      }).toString();
  const result = await referenceGet(
    url,
    options,
    (body) => (av ? alpha : twelve)(body, symbol, on),
    av ? undefined : { Authorization: 'apikey ' + key },
    !av
  );
  return { ...base, ...dated(on, result) };
}
export async function compareUsCloses(
  symbol: UsSymbol,
  on: string,
  options: ReferenceOptions & {
    alphaVantageKey?: string;
    twelveDataKey?: string;
    tolerance?: string;
  } = {}
) {
  validate(symbol, on);
  const { alphaVantageKey, twelveDataKey, signal, fetchImpl, tolerance = '0' } = options;
  validateTolerance(tolerance);
  if (notHistorical(on))
    return { status: 'incomplete', reason: 'historical-only', tolerance, difference: null, left: null, right: null } as const;
  if (!hasKey(alphaVantageKey) || !hasKey(twelveDataKey))
    return {
      status: 'incomplete',
      reason: 'forbidden',
      tolerance,
      difference: null,
      left: null,
      right: null
    } as const;
  const [left, right] = await Promise.all([
    readUsClose('alphavantage', symbol, on, { signal, fetchImpl, apiKey: alphaVantageKey }),
    readUsClose('twelvedata', symbol, on, { signal, fetchImpl, apiKey: twelveDataKey })
  ]);
  if (left.value === null || right.value === null)
    return { status: 'incomplete', left, right, tolerance, difference: null } as const;
  return {
    left,
    right,
    tolerance,
    ...compareDecimals(left.value, right.value, tolerance)
  } as const;
}

// IEX is a single venue. Keep it out of consolidated close comparisons.
export async function readAlpacaClose(
  symbol: UsSymbol,
  on: string,
  options: ReferenceOptions & { keyId?: string; secret?: string } = {}
) {
  validate(symbol, on);
  const base = {
    provider: 'alpaca',
    symbol,
    feed: 'iex',
    currency: 'USD',
    basis: 'close-unadjusted',
    timezone: 'America/New_York',
    source: 'https://docs.alpaca.markets/us/reference/stockbarsingle-1'
  } as const;
  if (notHistorical(on)) return { ...base, timestamp: null, ...historicalOnly(on) };
  const { keyId, secret } = options;
  if (!hasKey(keyId) || !hasKey(secret))
    return { ...base, timestamp: null, ...dated(on, failure('forbidden')), reason: 'credentials-required' as const };
  const url = new URL('https://data.alpaca.markets/v2/stocks/' + symbol + '/bars');
  // Both endpoints are inclusive. US daily bars start at midnight Eastern.
  url.search = new URLSearchParams({
    start: on + 'T04:00:00Z',
    end: on + 'T05:00:00Z',
    asof: on,
    timeframe: '1Day',
    feed: 'iex',
    adjustment: 'raw',
    currency: 'USD',
    limit: '1'
  }).toString();
  let timestamp: string | null = null;
  const result = await referenceGet(
    url,
    options,
    (body) => {
      if (
        body.symbol !== symbol ||
        !Array.isArray(body.bars) ||
        body.bars.length > 1 ||
        body.next_page_token != null
      )
        return failure('invalid-response');
      if (!body.bars.length) return failure('missing');
      const bar = body.bars[0];
      if (
        !object(bar) ||
        typeof bar.t !== 'string' ||
        typeof bar.c !== 'number' ||
        !/^\d{4}-\d{2}-\d{2}T0[45]:00:00(?:\.0+)?Z$/.test(bar.t) ||
        bar.t.slice(0, 10) !== on ||
        new Intl.DateTimeFormat('en-GB', {
          timeZone: base.timezone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23'
        }).format(new Date(bar.t)) !== '00:00'
      )
        return failure('invalid-response');
      const parsed = price(String(bar.c));
      if (parsed.status === 'available') timestamp = bar.t;
      return parsed;
    },
    { 'APCA-API-KEY-ID': keyId, 'APCA-API-SECRET-KEY': secret }
  );
  const report = { ...base, timestamp, ...dated(on, result) };
  // Only the remote 401/403 path reaches this point with a forbidden status.
  return result.status === 'forbidden' ? { ...report, reason: 'provider-forbidden' as const } : report;
}
