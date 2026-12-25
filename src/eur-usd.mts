import { FundDataError } from './errors.mts';
import { fundDay } from './fund-observation.mts';
import { awaitReferenceResponse, discardResponse, readResponseBytes } from './http-read.mts';

const ecb = 'EXR.D.USD.EUR.SP00.A';
const bundesbank = 'BBEX3.D.USD.EUR.BB.AC.000';

function parse(lines: string[], date: string, series: string) {
  const e = series === ecb;
  if (
    e
      ? !lines[0].startsWith(
          'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS,'
        )
      : lines[0].split(';')[1] !== series
  )
    return null;
  const records = e ? lines.slice(1) : lines.slice(1).filter((l) => /^\d{4}-/.test(l));
  if (records.length !== 1) return null;
  const row = records[0].split(e ? ',' : ';');
  if (
    e
      ? row.slice(0, 7).join(',') !== [series, 'D', 'USD', 'EUR', 'SP00', 'A', date].join(',') ||
        row[8] !== 'A'
      : row[0] !== date || row.length !== 3 || row[2] !== ''
  )
    return null;
  const value = e ? row[7] : row[1].replace(',', '.');
  return /^\d{1,3}\.\d{4}$/.test(value) && Number(value) > 0 ? value : null;
}

/** Compare two distribution channels for one ECB fixing, never two independent prices. */
export async function checkEuroReferenceRate(date: string, fetchImpl: typeof fetch = fetch) {
  if (!fundDay(date)) throw new FundDataError('FUND_DATA_INVALID_DATE');
  const periods = '?startPeriod=' + date + '&endPeriod=' + date + '&format=';
  async function read(series: string, url: string) {
    const base = { series, url, requestedOn: date };
    const deadline = AbortSignal.timeout(12000);
    try {
      const response = await awaitReferenceResponse(() => fetchImpl(url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        signal: deadline
      }), deadline);
      if (deadline.aborted) {
        discardResponse(response);
        deadline.throwIfAborted();
      }
      if (response.redirected || response.headers.has('Content-Range')) {
        discardResponse(response);
        return { ...base, status: 'unavailable', value: null, observedOn: null };
      }
      if (response.status !== 200 || !response.body) {
        discardResponse(response);
        return {
          ...base,
          status: response.status === 429 ? 'rate-limited' : 'unavailable',
          value: null,
          observedOn: null
        };
      }
      const bytes = await readResponseBytes(response, 32768, deadline);
      deadline.throwIfAborted();
      const lines = new TextDecoder('utf-8', { fatal: true })
        .decode(bytes)
        .trimEnd()
        .split(/\r?\n/);
      const value = parse(lines, date, series);
      return {
        ...base,
        value,
        observedOn: value ? date : null,
        status: value ? 'available' : 'unverified',
        retrievedAt: new Date().toISOString()
      };
    } catch {
      return { ...base, value: null, status: 'unavailable', observedOn: null };
    }
  }
  const sources = await Promise.all([
    read(
      ecb,
      'https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A' + periods + 'csvdata'
    ),
    read(
      bundesbank,
      'https://api.statistiken.bundesbank.de/rest/data/BBEX3/D.USD.EUR.BB.AC.000' + periods + 'csv'
    )
  ]);
  const [a, b] = sources;
  return {
    publisher: 'European Central Bank',
    unit: 'USD per 1 EUR',
    sources,
    status: !a.value || !b.value ? 'incomplete' : a.value === b.value ? 'match' : 'conflict'
  } as const;
}
