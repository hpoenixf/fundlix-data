import { FundDataError } from './errors.mts';
import { parseInput } from './input.mts';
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
  fetchImpl: FetchRead = fetch,
  signal?: AbortSignal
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
  const timeout = AbortSignal.timeout(12000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (deadline.aborted) return result('unavailable');
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      credentials: 'omit',
      signal: deadline
    });
    if (deadline.aborted) {
      void response.body?.cancel().catch(() => {});
      return result('unavailable');
    }
    if (response.redirected || response.headers.has('Content-Range')) {
      void response.body?.cancel().catch(() => {});
      return result('unavailable');
    }
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      return result(response.status === 429 ? 'rate-limited' : 'unavailable');
    }
    if (
      Number(response.headers.get('content-length')) > limit ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
    ) {
      await response.body.cancel();
      return result('unavailable');
    }
    const reader = response.body.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        deadline.throwIfAborted();
        if (done) break;
        size += value.byteLength;
        if (size > limit) return result('unavailable');
        chunks.push(value);
      }
    } finally {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const payload = parseInput(Buffer.concat(chunks)) as { observations?: unknown };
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
