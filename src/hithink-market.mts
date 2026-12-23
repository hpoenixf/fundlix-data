import { FundDataError } from './errors.mts';
import { asiaDay, decimalPattern, fundDay } from './fund-observation.mts';
import { readItems, type Transport } from './hithink-http.mts';
import { object } from './input.mts';

// The vendor explicitly defines adjust:null as forward adjusted. This is not a
// FundObservation.close and cannot be compared with Wind's unadjusted series.
export async function readHiThinkAdjustedCloses(
  options: Transport & { thscode: string; from: string; through: string }
) {
  const { thscode, from, through } = options;
  if (typeof thscode !== 'string' || !/^\d{6}\.(SH|SZ)$/.test(thscode))
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  if (!fundDay(from) || !fundDay(through)) throw new FundDataError('FUND_DATA_INVALID_DATE');
  const start = Date.parse(from + 'T00:00:00+08:00');
  const end = Date.parse(through + 'T00:00:00+08:00');
  if (end < start || end - start > 30 * 86400000)
    throw new FundDataError('FUND_DATA_INVALID_RANGE');
  const url = new URL('https://fuyao.aicubes.cn/api/fund/market/historical');
  url.search = new URLSearchParams({
    thscode,
    interval: '1d',
    start: String(start),
    end: String(end)
  }).toString();
  const base = {
    thscode,
    from,
    through,
    basis: 'close-forward-adjusted',
    currency: null,
    source: { provider: 'hithink', path: url.pathname },
    unadjustedComparison: 'incomparable'
  } as const;
  // Freeze the cutoff before the request: crossing midnight during a retry must not
  // promote an unconfirmed bar from the original request day.
  const clock = options.now ?? (() => new Date());
  const requestedAt = clock().toISOString();
  const cutoffDay = asiaDay(Date.parse(requestedAt));
  const result = await readItems(url, options);
  if (result.status !== 'ok') return { ...base, status: result.status, observations: null };
  const retrievedAt = clock().toISOString();
  const today = asiaDay(Date.parse(retrievedAt));
  const invalid = { ...base, status: 'invalid-response', observations: null } as const;
  const days = new Set<string>();
  const observations = [];
  for (const row of result.items) {
    if (
      !object(row) ||
      typeof row.date_ms !== 'number' ||
      !Number.isSafeInteger(row.date_ms) ||
      row.date_ms < start ||
      row.date_ms >= end + 86400000 ||
      (row.thscode !== undefined && row.thscode !== thscode)
    )
      return invalid;
    const observedOn = asiaDay(row.date_ms);
    const close = row.close_price;
    if (
      observedOn > today ||
      days.has(observedOn) ||
      (close !== null &&
        (typeof close !== 'number' || close <= 0 || !decimalPattern.test(String(close))))
    )
      return invalid;
    days.add(observedOn);
    // date_ms identifies the trading day, not when the close became final.
    if (close !== null && observedOn >= cutoffDay) {
      observations.push({ observedOn, value: null, reason: 'same-day-finality-unconfirmed' as const });
    } else {
      observations.push({ observedOn, value: close === null ? null : String(close) });
    }
  }
  observations.sort((a, b) => a.observedOn.localeCompare(b.observedOn));
  return {
    ...base,
    requestedAt,
    retrievedAt,
    observations,
    status: observations.some((row) => row.value !== null) ? 'available' : 'missing'
  } as const;
}
