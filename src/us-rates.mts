import { selectSofrAsOf } from './sofr-history.mts';
import { FundDataError } from './errors.mts';
import { object } from './input.mts';
import { fundDay } from './fund-observation.mts';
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

function rate(value: unknown): Parsed {
  if (typeof value !== 'string' || !/^-?\d{1,3}(?:\.\d{1,8})?$/.test(value))
    return failure('invalid-response');
  return { status: 'available', value };
}
export async function readFredDgs10(on: string, options: KeyOptions & { vintage?: string } = {}) {
  requireDay(on);
  const { vintage, apiKey } = options;
  if (vintage !== undefined) {
    requireDay(vintage);
    if (vintage < on) throw new FundDataError('FUND_DATA_INVALID_RANGE');
  }
  const base = {
    series: 'DGS10',
    unit: 'percent',
    frequency: 'daily',
    vintage: vintage ?? null,
    source: 'https://fred.stlouisfed.org/series/DGS10',
    notice:
      'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.'
  } as const;
  if (!hasKey(apiKey)) return { ...base, ...dated(on, failure('forbidden')) };
  const url = new URL('https://api.stlouisfed.org/fred/series/observations');
  url.search = new URLSearchParams({
    series_id: 'DGS10',
    file_type: 'json',
    observation_start: on,
    observation_end: on,
    ...(vintage ? { realtime_start: vintage, realtime_end: vintage } : {}),
    api_key: apiKey
  }).toString();
  let confirmed: string | null = null;
  const r = await referenceGet(url, options, (body) => {
    const expectedEnvelope = {
      observation_start: on,
      observation_end: on,
      units: 'lin',
      output_type: 1,
      offset: 0
    };
    if (Object.entries(expectedEnvelope).some(([key, value]) => Object.hasOwn(body, key) && body[key] !== value))
      return failure('invalid-response');
    const hasRealtime = Object.hasOwn(body, 'realtime_start') || Object.hasOwn(body, 'realtime_end');
    if (
      hasRealtime &&
      (!fundDay(body.realtime_start) ||
        body.realtime_start !== body.realtime_end ||
        (vintage !== undefined && body.realtime_start !== vintage))
    )
      return failure('invalid-response');
    const rows = body.observations;
    if (!Array.isArray(rows) || body.count !== rows.length || rows.length > 1)
      return failure('invalid-response');
    if (!rows.length) return failure('missing');
    const row = rows[0];
    if (
      !object(row) ||
      row.date !== on ||
      !fundDay(row.realtime_start) ||
      row.realtime_start !== row.realtime_end ||
      (vintage !== undefined && row.realtime_start !== vintage) ||
      (hasRealtime && row.realtime_start !== body.realtime_start) ||
      row.realtime_start < on
    )
      return failure('invalid-response');
    confirmed = row.realtime_start;
    return row.value === '.' ? failure('missing') : rate(row.value);
  });
  return { ...base, vintage: confirmed ?? base.vintage, ...dated(on, r) };
}

type VintageOptions = { asOf: string; history?: unknown };
export function readSofr(on: string, options: VintageOptions): Promise<ReturnType<typeof selectSofrAsOf>>;
export function readSofr(on: string, options?: ReferenceOptions): ReturnType<typeof latestSofr>;
export async function readSofr(on: string, options: ReferenceOptions | VintageOptions = {}) {
  if ('asOf' in options) return selectSofrAsOf(on, options.asOf, options.history);
  if ('history' in options) throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  return latestSofr(on, options);
}
async function latestSofr(on: string, options: ReferenceOptions) {
  requireDay(on);
  const url = new URL('https://markets.newyorkfed.org/api/rates/secured/sofr/search.json');
  url.search = new URLSearchParams({ startDate: on, endDate: on }).toString();
  const r = await referenceGet(url, options, (body) => {
    const rows = body.refRates;
    if (!Array.isArray(rows) || rows.length > 1) return failure('invalid-response');
    if (!rows.length) return failure('missing');
    const row = rows[0];
    if (
      !object(row) ||
      row.type !== 'SOFR' ||
      row.effectiveDate !== on ||
      typeof row.percentRate !== 'number'
    )
      return failure('invalid-response');
    return rate(String(row.percentRate));
  });
  return {
    series: 'SOFR',
    unit: 'percent',
    frequency: 'daily',
    source: url.href,
    ...dated(on, r)
  } as const;
}
