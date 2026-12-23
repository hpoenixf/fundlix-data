import { FundDataError } from './errors.mts';
import { object } from './input.mts';
import { fundDay, decimalPattern } from './fund-observation.mts';
import { referencePostQuery, failure, type ReferenceOptions } from './reference-http.mts';

const series = 'CUUR0000SA0';
export async function readCpiU(month: string, options: ReferenceOptions = {}) {
  if (typeof month !== 'string' || !fundDay(month + '-01'))
    throw new FundDataError('FUND_DATA_INVALID_DATE');
  // BLS v1's single-series GET only serves three recent years. A bounded
  // one-year read uses the official JSON query signature and needs no key.
  const url = new URL('https://api.bls.gov/publicAPI/v1/timeseries/data/');
  const year = month.slice(0, 4);
  const query = { seriesid: [series], startyear: year, endyear: year };
  const result = await referencePostQuery(url, options, query, (body) => {
    if (body.status !== 'REQUEST_SUCCEEDED') return failure('unavailable');
    const list = object(body.Results) && body.Results.series;
    if (
      !Array.isArray(list) ||
      list.length !== 1 ||
      !object(list[0]) ||
      list[0].seriesID !== series ||
      !Array.isArray(list[0].data)
    )
      return failure('invalid-response');
    const rows = list[0].data;
    if (
      !rows.every(
        (row) =>
          object(row) &&
          row.year === year &&
          typeof row.period === 'string' &&
          /^M(?:0[1-9]|1[0-3])$/.test(row.period)
      )
    )
      return failure('invalid-response');
    const matches = rows.filter(
      (row) => row.period === 'M' + month.slice(5)
    );
    if (!matches.length) return failure('missing');
    const value = matches[0].value;
    if (
      matches.length !== 1 ||
      typeof value !== 'string' ||
      !decimalPattern.test(value) ||
      Number(value) <= 0
    )
      return failure('invalid-response');
    return { status: 'available', value };
  });
  return {
    series,
    source: url.href,
    frequency: 'monthly',
    unit: 'index (1982-84=100)',
    seasonallyAdjusted: false,
    requestedMonth: month,
    observedMonth: result.status === 'available' ? month : null,
    retrievedAt:
      result.status === 'available' || result.status === 'missing'
        ? new Date().toISOString()
        : null,
    ...result
  } as const;
}
