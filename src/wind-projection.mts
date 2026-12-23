import { asiaDay, fundObservation, decimalPattern } from './fund-observation.mts';
import { check, label } from './research-profile.mts';
import { range } from './disclosures.mts';
import { object } from './input.mts';
export type WindCloseProjection = {
  schemaVersion: 'wind-fund-daily-close@1';
  source: {
    provider: 'Wind';
    domain: 'fund_data';
    tool: 'get_fund_kline';
    priceField: 'MATCH';
    period: '1d';
    adjustment: string;
    suspended: 'excluded-by-request';
  };
  windCode: string;
  beginDate: string;
  endDate: string;
  identityConfirmation: 'response-column' | 'request-only';
  rows: readonly { date: string; close: number | null }[];
};
export function mapWindCloses(
  query: {
    windCode: string;
    beginDate: string;
    endDate: string;
    retrievedAt: string;
    currency: string;
    currencySource: string;
  },
  projection: WindCloseProjection | { status: 'forbidden' | 'missing' | 'unavailable' }
) {
  const { windCode, beginDate, endDate, retrievedAt, currency, currencySource } = query;
  check(
    label(windCode) &&
      /^\d{6}\.(SH|SZ)$/.test(windCode) &&
      label(currencySource) &&
      label(currency) &&
      /^[A-Z]{3}$/.test(currency)
  );
  const dates = range(beginDate, endDate, 31);
  check(object(projection));
  if ('status' in projection) {
    check(['forbidden', 'missing', 'unavailable'].includes(projection.status));
    return { status: projection.status, observations: null } as const;
  }
  const { source, identityConfirmation } = projection;
  if (!source || source.provider !== 'Wind')
    return { status: 'unsupported-source', observations: null } as const;
  if (projection.windCode !== windCode)
    return { status: 'identity-mismatch', observations: null } as const;
  if (source.adjustment !== 'unadjusted')
    return { status: 'adjustment-unconfirmed', observations: null } as const;
  check(
    projection.schemaVersion === 'wind-fund-daily-close@1' &&
      projection.beginDate === beginDate &&
      projection.endDate === endDate &&
      source.provider === 'Wind' &&
      source.domain === 'fund_data' &&
      source.tool === 'get_fund_kline' &&
      source.period === '1d' &&
      source.priceField === 'MATCH' &&
      source.suspended === 'excluded-by-request' &&
      (identityConfirmation === 'response-column' || identityConfirmation === 'request-only')
  );
  check(Array.isArray(projection.rows) && projection.rows.length <= dates.length);
  const seen = new Map<string, number | null>();
  for (const row of projection.rows) {
    check(object(row));
    const { date, close } = row;
    check(
      typeof date === 'string' &&
        dates.includes(date) &&
        !seen.has(date) &&
        (close === null ||
          (typeof close === 'number' && Number.isFinite(close) && close > 0 && decimalPattern.test(String(close))))
    );
    seen.set(date, close);
  }
  const unconfirmedCloseDays: string[] = [];
  const observations = dates.map((observedOn) => {
    const close = seen.get(observedOn);
    const observation = fundObservation({
      fund: {
        market: windCode.endsWith('.SH') ? 'SSE' : 'SZSE',
        code: windCode.slice(0, 6),
        shareClass: null
      },
      metric: 'close',
      basis: 'close-unadjusted',
      currency,
      unit: 'currency-per-share',
      value: close == null ? null : String(close),
      observedOn,
      reportPeriodEnd: null,
      disclosedOn: null,
      retrievedAt,
      status: close == null ? 'missing' : 'available',
      source: {
        provider: 'wind',
        reference: 'fund_data/get_fund_kline/MATCH/' + windCode,
        identityEvidence:
          identityConfirmation === 'response-column' ? 'verified-response' : 'request-only'
      }
    });
    // Projection @1 carries a trading date and a bar, but no finalization event.
    // Validate the supplied price and timestamps before withholding a same-day bar.
    if (observation.value !== null && observedOn === asiaDay(Date.parse(observation.retrievedAt))) {
      unconfirmedCloseDays.push(observedOn);
      return { ...observation, value: null, status: 'missing' as const };
    }
    return observation;
  });
  return {
    ...(unconfirmedCloseDays.length ? { unconfirmedCloseDays } : {}),
    status: observations.some((r) => r.value !== null) ? 'available' : 'missing',
    currencySource,
    observations
  } as const;
}
