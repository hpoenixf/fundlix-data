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
    av ? undefined : 'apikey ' + key,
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
