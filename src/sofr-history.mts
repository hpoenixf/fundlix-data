import { exact } from './input.mts';
import { FundDataError } from './errors.mts';
import { requireDay } from './reference-http.mts';

const invalid = (): never => {
  throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
};
const badDate = (): never => {
  throw new FundDataError('FUND_DATA_INVALID_DATE');
};

function instant(raw: unknown) {
  if (typeof raw !== 'string') return badDate();
  const match =
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)(\[America\/New_York\])?$/.exec(
      raw
    );
  if (!match || match[5] === '-00:00' || /[+-]14:(?!00)/.test(raw)) return badDate();
  requireDay(match[1]);
  const time = Date.parse(raw.split('[')[0]);
  if (!Number.isFinite(time)) return badDate();
  if (match[6]) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(time);
    const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const wall =
      p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second;
    if (wall !== raw.slice(0, 19)) return badDate();
  }
  return new Date(time).toISOString();
}

// SOFR is published for the preceding New York transaction day. This is a
// necessary date-level condition, not evidence of the exact publication time.
function newYorkDay(value: string) {
  const fields = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date(value)).map(({ type, value }) => [type, value])
  );
  return fields.year.padStart(4, '0') + '-' + fields.month + '-' + fields.day;
}

function reference(value: unknown) {
  if (typeof value !== 'string' || value.length > 1024 || !URL.canParse(value)) return invalid();
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    return invalid();
  return url.href;
}

// NY Fed operating_policy_200212: the first official SOFR had value date 2018-04-02.
// Older indicative/research observations are not published fixings.
const firstOfficialEffectiveDay = '2018-04-02';

// A supplied ledger must explicitly cover the cutoff. A latest-rate lookup cannot prove a vintage.
export function selectSofrAsOf(on: string, asOf: string, history?: unknown) {
  requireDay(on);
  const cutoff = instant(asOf);
  const base = { series: 'SOFR', unit: 'percent', observedOn: on, asOf: cutoff } as const;
  const missing = (reason: 'history-unavailable' | 'not-yet-published' | 'incomplete-history' | 'before-series-start') =>
    ({ ...base, status: 'missing', value: null, reason, version: null }) as const;
  if (on < firstOfficialEffectiveDay) return missing('before-series-start');
  if (history === undefined) return missing('history-unavailable');
  const h = exact(history, ['on', 'completeThrough', 'retrievedAt', 'source', 'versions']);
  if (h.on !== on || !Array.isArray(h.versions) || h.versions.length > 64) return invalid();
  const retrievedAt = instant(h.retrievedAt);
  const completeThrough = instant(h.completeThrough);
  const source = reference(h.source);
  if (completeThrough > retrievedAt) return invalid();
  const versions = h.versions
    .map((raw) => {
      const row = exact(raw, ['id', 'kind', 'publishedAt', 'value', 'reference']);
      const publishedAt = instant(row.publishedAt);
      if (
        typeof row.id !== 'string' ||
        !/^[a-zA-Z0-9_.-]{1,80}$/.test(row.id) ||
        (row.kind !== 'initial' && row.kind !== 'revision') ||
        typeof row.value !== 'string' ||
        !/^-?\d{1,3}(?:\.\d{1,8})?$/.test(row.value) ||
        publishedAt > retrievedAt ||
        newYorkDay(publishedAt) <= on
      )
        return invalid();
      return {
        id: row.id,
        kind: row.kind,
        publishedAt,
        value: row.value,
        reference: reference(row.reference)
      };
    })
    .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  if (
    new Set(versions.map((v) => v.id)).size !== versions.length ||
    new Set(versions.map((v) => v.publishedAt)).size !== versions.length ||
    versions.slice(1).some((v) => v.kind !== 'revision')
  )
    return invalid();
  if (!versions.length || versions[0].kind !== 'initial') return missing('incomplete-history');
  // The NY Fed distinguishes a same-publication-day rate revision from a later
  // historical recalculation. Compare NY calendar dates, not UTC dates or an
  // assumed release hour; a caller-provided ledger is not official attestation.
  const publicationDay = newYorkDay(versions[0].publishedAt);
  if (versions.slice(1).some((v) => newYorkDay(v.publishedAt) !== publicationDay))
    return invalid();
  if (completeThrough < cutoff) return missing('incomplete-history');
  const selected = versions.filter((v) => v.publishedAt <= cutoff).at(-1);
  if (!selected) return missing('not-yet-published');
  const { value, ...version } = selected;
  return {
    ...base,
    status: 'available',
    value,
    version,
    initialPublishedAt: versions[0].publishedAt,
    retrievedAt,
    completeThrough,
    source,
    identityEvidence: 'caller-supplied'
  } as const;
}
