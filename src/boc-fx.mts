import { FundDataError } from './errors.mts';
import { parseInput } from './input.mts';
import { awaitReferenceResponse, discardResponse, readResponseBytes } from './http-read.mts';
import { fundDay } from './fund-observation.mts';

// Official, daily indicative reference rate. Not a fund NAV, trade price or end-of-day quote.
const series = 'FXUSDCAD';
const publisher = 'Bank of Canada';
const guide = 'https://www.bankofcanada.ca/valet-api-how-to/';
const terms = 'https://www.bankofcanada.ca/terms/';
const limit = 32 * 1024;
type FetchRead = (input: string, init: RequestInit) => Promise<Response>;
type FxResult = {
  status: 'available' | 'not-reported' | 'unavailable' | 'rate-limited';
  observedOn: string | null;
  requestedOn: string;
  value: string | null;
  baseCurrency: 'USD';
  quoteCurrency: 'CAD';
  unit: 'CAD per 1 USD';
  source: { publisher: string; series: string; url: string; terms: string; guide: string };
  retrievedAt: string | null;
};

export async function readBankOfCanadaUsdCad(
  date: string,
  fetchImpl: FetchRead = fetch
): Promise<FxResult> {
  if (!fundDay(date)) throw new FundDataError('FUND_DATA_INVALID_DATE');
  const url =
    'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?start_date=' +
    date +
    '&end_date=' +
    date;
  const base = {
    requestedOn: date,
    baseCurrency: 'USD',
    quoteCurrency: 'CAD',
    unit: 'CAD per 1 USD',
    source: { publisher, series, url, terms, guide }
  } as const;
  const result = (
    status: FxResult['status'],
    value: string | null = null,
    read = false
  ): FxResult => ({
    ...base,
    status,
    observedOn: value === null ? null : date,
    value,
    retrievedAt: read ? new Date().toISOString() : null
  });
  const deadline = AbortSignal.timeout(12000);
  try {
    const response = await awaitReferenceResponse(() => fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      credentials: 'omit',
      signal: deadline
    }), deadline);
    if (deadline.aborted) {
      discardResponse(response);
      return result('unavailable');
    }
    if (response.redirected || response.headers.has('Content-Range')) {
      discardResponse(response);
      return result('unavailable');
    }
    if (response.status !== 200 || !response.body) {
      discardResponse(response);
      return result(response.status === 429 ? 'rate-limited' : 'unavailable');
    }
    if (
      Number(response.headers.get('content-length')) > limit ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
    ) {
      discardResponse(response);
      return result('unavailable');
    }
    const payload = parseInput(await readResponseBytes(response, limit, deadline)) as { observations?: unknown };
    deadline.throwIfAborted();
    if (!Array.isArray(payload?.observations)) return result('unavailable');
    const rows = payload.observations;
    if (rows.length === 0) return result('not-reported', null, true);
    if (rows.length !== 1 || rows[0]?.d !== date) return result('unavailable');
    const value = rows[0]?.[series]?.v;
    if (typeof value !== 'string' || !/^\d{1,4}(?:\.\d{1,10})?$/.test(value) || Number(value) <= 0)
      return result('unavailable');
    return result('available', value, true);
  } catch {
    return result('unavailable');
  }
}
