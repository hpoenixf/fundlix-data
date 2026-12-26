import { FundDataError } from './errors.mts';
import {
  asiaDay,
  fundDay,
  fundIdentity,
  fundObservation,
  selectFundObservation,
  type FundObservation
} from './fund-observation.mts';
import { readItems, type FailureState, type Transport } from './hithink-http.mts';
import { object } from './input.mts';

const navUrl = 'https://fuyao.aicubes.cn/api/fund/performance/nav';
type NavOptions = Transport & { fund: unknown; thscode: unknown; currency: unknown };
function identify({ fund, thscode, currency }: NavOptions) {
  const f = fundIdentity(fund);
  if (
    f.market !== 'CN-OTC' ||
    typeof thscode !== 'string' ||
    !/^\d{6}\.[A-Z]{2,6}$/.test(thscode) ||
    thscode.slice(0, 6) !== f.code ||
    /\.(SH|SZ|HK)$/.test(thscode) ||
    typeof currency !== 'string' ||
    !/^[A-Z]{3}$/.test(currency)
  )
    throw new FundDataError('FUND_DATA_INVALID_NAV_REQUEST');
  return { fund: f, thscode, currency };
}

function decimal(value: unknown) {
  if (value == null) return null;
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,12})?$/.test(String(value))
  )
    throw Error('FUND_DATA_INVALID_NAV_VALUE');
  return String(value);
}

async function readNavMonth(options: NavOptions & { checkSnapshot?: boolean }) {
  const { fund, thscode, currency } = identify(options);
  const { apiKey, signal, fetchImpl, retryRateLimit, now, checkSnapshot } = options;
  const transport = { apiKey, signal, fetchImpl, retryRateLimit };
  const fail = (status: FailureState) =>
    ({ status, thscode, observations: [], latest: null, snapshot: 'unchecked', providerMissing: status === 'missing' }) as const;
  const url = new URL(navUrl);
  url.search = new URLSearchParams({ thscode, range: 'month', nav_type: 'unit' }).toString();
  const result = await readItems(url, transport);
  if (result.status !== 'ok') return fail(result.status);
  if (result.items.length > 40) return fail('invalid-response');
  const retrievedAt = (now?.() ?? new Date()).toISOString();
  const observations: FundObservation[] = [];
  const dates = new Set<string>();
  try {
    for (const row of result.items) {
      if (
        !object(row) ||
        typeof row.nav_date !== 'number' ||
        !Number.isSafeInteger(row.nav_date) ||
        row.nav_date <= 0 ||
        row.nav_date > 253402271999999 ||
        (row.thscode !== undefined && row.thscode !== thscode)
      )
        return fail('invalid-response');
      const observedOn = asiaDay(row.nav_date);
      if (dates.has(observedOn)) return fail('invalid-response');
      dates.add(observedOn);
      const value = decimal(row.unit_nav);
      observations.push(
        fundObservation({
          fund,
          metric: 'unit-nav',
          basis: 'per-share-unadjusted',
          unit: 'currency-per-share',
          currency,
          value,
          observedOn,
          reportPeriodEnd: null,
          disclosedOn: null,
          retrievedAt,
          status: value === null ? 'missing' : 'available',
          source: {
            provider: 'hithink',
            reference:
              'https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/fund-performance.md#performance-nav',
            identityEvidence: 'request-only'
          }
        })
      );
    }
  } catch {
    return fail('invalid-response');
  }
  observations.sort((a, b) => a.observedOn.localeCompare(b.observedOn));
  const latest =
    observations
      .slice()
      .reverse()
      .find((x) => x.status === 'available') ?? null;
  let snapshot: 'unchecked' | 'consistent' | 'different' | 'unverified' = 'unchecked';
  if (checkSnapshot === true && latest) {
    const discovery = new URL(navUrl + '-snapshot');
    discovery.searchParams.set('thscodes', thscode);
    const reply = await readItems(discovery, transport);
    snapshot = 'unverified';
    if (reply.status === 'ok' && reply.items.length === 1) {
      const row = reply.items[0];
      if (
        object(row) &&
        row.thscode === thscode &&
        // The snapshot's NAV date is optional Shanghai midnight. The separate
        // change-percentage date never establishes a unit NAV's valuation day.
        row.nav_date === Date.parse(latest.observedOn + 'T00:00:00+08:00') &&
        typeof row.unit_nav === 'number' &&
        Number.isFinite(row.unit_nav) &&
        row.unit_nav >= 0
      )
        snapshot = Number(latest.value) === row.unit_nav ? 'consistent' : 'different';
    }
  }
  return {
    status: latest ? 'available' : 'missing',
    thscode,
    observations,
    latest,
    snapshot,
    providerMissing: false
  } as const;
}

export async function readHiThinkNavMonth(options: NavOptions & { checkSnapshot?: boolean }) {
  const { providerMissing: _, ...publicResult } = await readNavMonth(options);
  return publicResult;
}

export async function readHiThinkUnitNav(options: NavOptions & { on: unknown }) {
  const { fund } = identify(options);
  const { on } = options;
  if (!fundDay(on)) throw new FundDataError('FUND_DATA_INVALID_NAV_REQUEST');
  const query = { fund, metric: 'unit-nav' as const, on, knownBy: null };
  const result = await readNavMonth({ ...options, checkSnapshot: false });
  if (result.providerMissing || (result.status !== 'available' && result.status !== 'missing'))
    return {
      schemaVersion: 'fundlix-fund-observation-result@1',
      query,
      status: result.status,
      reason: 'provider-state',
      observation: null
    } as const;
  return selectFundObservation(query, result.observations);
}
