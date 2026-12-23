import { FundDataError } from './errors.mts';
import { fundDay, fundIdentity, type FundIdentity } from './fund-observation.mts';
import { check, label, publication, sameFund, type Publication } from './research-profile.mts';
import { range } from './disclosures.mts';

const zones = { SSE: 'Asia/Shanghai', NYSE: 'America/New_York' } as const;
type Venue = keyof typeof zones;
export type MarketSession = Publication & {
  market: Venue;
  timeZone: string;
  day: string;
  from: string;
  through: string;
  announcedAt: string;
  status: 'open' | 'closed' | 'early-close';
  closeLocal: string | null;
};
type TimestampField = 'knownAt' | 'announcedAt' | 'publishedAt';

function invalidTimestamp(field: TimestampField) {
  return Object.assign(new FundDataError('FUND_DATA_INVALID_CONTRACT'), { field });
}
function timestampText(value: unknown, field: TimestampField) {
  if (typeof value !== 'string') throw invalidTimestamp(field);
  return value;
}
function instant(value: unknown, field: TimestampField) {
  const t = timestampText(value, field);
  if (
    !fundDay(t.slice(0, 10)) ||
    t.endsWith('-00:00') ||
    !/^.{10}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(t)
  )
    throw invalidTimestamp(field);
  const time = Date.parse(t);
  if (!Number.isFinite(time)) throw invalidTimestamp(field);
  return time;
}
function publicationInstant(
  value: string,
  field: 'announcedAt' | 'publishedAt',
  retrievedAt: string
) {
  const time = instant(value, field);
  // A document may be retrieved after a historical query's cutoff, but the
  // reported retrieval of this particular published version cannot precede it.
  if (time > Date.parse(retrievedAt)) throw invalidTimestamp(field);
  return time;
}

function disclosureTimestamp(
  value: unknown,
  field: 'announcedAt' | 'publishedAt',
  disclosedOn: string
) {
  const t = timestampText(value, field);
  if (disclosedOn !== t.slice(0, 10)) throw invalidTimestamp(field);
  return t;
}
export function readMarketCalendar(
  q: { market: Venue; from: string; through: string; knownAt: string },
  rows: readonly MarketSession[]
) {
  const cutoff = instant(q.knownAt, 'knownAt');
  check(Object.hasOwn(zones, q.market));
  const byDay = new Map<string, MarketSession[]>();
  for (const r of rows) {
    if (r.market !== q.market) continue;
    publication(r);
    check(
      r.timeZone === zones[r.market] &&
        fundDay(r.day) &&
        fundDay(r.from) &&
        fundDay(r.through) &&
        r.from <= r.day &&
        r.day <= r.through
    );
    check(['closed', 'open', 'early-close'].includes(r.status));
    check(
      r.status === 'closed'
        ? r.closeLocal === null
        : label(r.closeLocal) && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.closeLocal)
    );
    const announcedAt = disclosureTimestamp(r.announcedAt, 'announcedAt', r.disclosedOn);
    if (publicationInstant(announcedAt, 'announcedAt', r.retrievedAt) > cutoff) continue;
    const group = byDay.get(r.day) ?? [];
    group.push(r);
    byDay.set(r.day, group);
  }
  return range(q.from, q.through, 2200).map((day) => {
    const history = (byDay.get(day) ?? []).sort(
      (a, b) => instant(b.announcedAt, 'announcedAt') - instant(a.announcedAt, 'announcedAt')
    );
    const ambiguous =
      history.length > 1 &&
      instant(history[0].announcedAt, 'announcedAt') === instant(history[1].announcedAt, 'announcedAt');
    const session = ambiguous ? null : (history[0] ?? null);
    return {
      day,
      session,
      status: ambiguous ? 'ambiguous' : (session?.status ?? 'unknown'),
      history
    };
  });
}
export type NavDisclosure = Publication & {
  fund: FundIdentity;
  valuationDay: string;
  rule: string | null;
  publishedAt: string | null;
};
export function readNavDisclosures(
  q: { fund: FundIdentity; from: string; through: string; knownAt: string },
  rows: readonly NavDisclosure[]
) {
  fundIdentity(q.fund);
  const cutoff = instant(q.knownAt, 'knownAt');
  const eligible = rows.filter((r) => {
    publication(r);
    check(
      fundDay(r.valuationDay) &&
        r.valuationDay <= r.disclosedOn &&
        (r.rule === null || label(r.rule))
    );
    const publishedAt =
      r.publishedAt === null ? null : disclosureTimestamp(r.publishedAt, 'publishedAt', r.disclosedOn);
    return (
      sameFund(fundIdentity(r.fund), q.fund) &&
      publishedAt !== null &&
      publicationInstant(publishedAt, 'publishedAt', r.retrievedAt) <= cutoff
    );
  });
  return range(q.from, q.through).map((day) => ({
    day,
    records: eligible.filter((r) => r.valuationDay === day)
  }));
}
