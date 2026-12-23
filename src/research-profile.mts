import { FundDataError } from './errors.mts';
import { fundDay, fundIdentity, type FundIdentity } from './fund-observation.mts';

export type Publication = Readonly<{
  source: string;
  revision: string;
  disclosedOn: string;
  retrievedAt: string;
}>;

export function check(ok: unknown): asserts ok {
  if (!ok) throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
}
export function label(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && value.length > 0;
}
export function publication(p: Publication) {
  check(p && label(p.source) && label(p.revision) && fundDay(p.disclosedOn));
  check(
    typeof p.retrievedAt === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(p.retrievedAt) &&
      fundDay(p.retrievedAt.slice(0, 10)) &&
      Number.isFinite(Date.parse(p.retrievedAt)) &&
      Number(p.retrievedAt.slice(11, 13)) < 24 &&
      // A date-only disclosure cannot have been retrieved before the
      // earliest possible civil start of that date (UTC+14).
      Date.parse(p.disclosedOn + 'T00:00:00+14:00') <= Date.parse(p.retrievedAt)
  );
}
export function sameFund(a: FundIdentity, b: FundIdentity) {
  return a.market === b.market && a.code === b.code && a.shareClass === b.shareClass;
}
export type Benchmark = Readonly<{
  text: string;
  components?: readonly {
    id: string;
    weightPercent: number | null;
    effectiveOn: string;
    through: string | null;
  }[];
  originalCurrency?: string | null;
  alreadyConverted?: boolean | null;
  hedgeDisclosure?: string | null;
  id: string | null;
  basis: 'price' | 'total-return' | 'net-total-return' | 'composite' | null;
  currency: string | null;
}>;
export type FundProfile = Publication &
  Readonly<{
    fund: FundIdentity;
    currency: string;
    name: string;
    parentId: string;
    listedAs: string | null;
    targetEtf: FundIdentity | null;
    inception: string;
    effectiveOn: string;
    trackingIndex: string | null;
    benchmark: Benchmark | null;
    distribution: string | null;
    annualPercent: {
      management: number | null;
      custody: number | null;
      salesService: number | null;
      allIn: number | null;
    };
    transactionPercent: { subscription: number | null; redemption: number | null };
    fx: {
      hedged: boolean | null;
      rule: string | null;
      timeZone: string | null;
      fixing: string | null;
      rateType: string | null;
    } | null;
  }>;
export type ProfileQuery = { on: string; knownBy: string } & (
  { fund: FundIdentity; currency: string } | { name: string }
);

export function validateProfile(p: FundProfile) {
  publication(p);
  fundIdentity(p.fund);
  if (p.targetEtf !== null) fundIdentity(p.targetEtf);
  check(label(p.name) && label(p.parentId) && label(p.currency) && /^[A-Z]{3}$/.test(p.currency));
  check(fundDay(p.inception) && fundDay(p.effectiveOn));
  for (const field of [p.listedAs, p.trackingIndex, p.distribution])
    check(field === null || label(field));
  const b = p.benchmark;
  if (b !== null) {
    check(b);
    if (b.originalCurrency != null) check(/^[A-Z]{3}$/.test(b.originalCurrency));
    if (b.alreadyConverted != null) check(typeof b.alreadyConverted === 'boolean');
    if (b.hedgeDisclosure != null) check(label(b.hedgeDisclosure));
    if (b.components !== undefined) {
      check(b.basis === 'composite' && Array.isArray(b.components));
      for (const c of b.components)
        check(
          label(c.id) &&
            fundDay(c.effectiveOn) &&
            (c.through === null || (fundDay(c.through) && c.through >= c.effectiveOn)) &&
            (c.weightPercent === null ||
              (Number.isFinite(c.weightPercent) && c.weightPercent >= 0 && c.weightPercent <= 100))
        );
    }
    check(
      b &&
        label(b.text) &&
        (b.id === null || label(b.id)) &&
        (b.currency === null || (label(b.currency) && /^[A-Z]{3}$/.test(b.currency))) &&
        (b.basis === null ||
          ['price', 'total-return', 'net-total-return', 'composite'].includes(b.basis))
    );
  }
  if (p.fx !== null) {
    check(p.fx && (p.fx.hedged === null || typeof p.fx.hedged === 'boolean'));
    for (const v of [p.fx.rule, p.fx.timeZone, p.fx.fixing, p.fx.rateType])
      check(v === null || label(v));
  }
  const a = p.annualPercent,
    t = p.transactionPercent;
  check(a && t);
  for (const v of [a.management, a.custody, a.salesService, a.allIn, t.subscription, t.redemption])
    check(v === null || (Number.isFinite(v) && v >= 0 && v <= 100));
}

// One immutable disclosure per share/version. Never carry an individual field
// from a later disclosure into an earlier version.
export function selectFundProfile(query: ProfileQuery, versions: readonly FundProfile[]) {
  check(fundDay(query.on) && fundDay(query.knownBy) && query.on <= query.knownBy);
  if ('fund' in query) {
    fundIdentity(query.fund);
    check(!('name' in query) && label(query.currency) && /^[A-Z]{3}$/.test(query.currency));
  } else check(label(query.name));
  const groups = new Map<string, FundProfile[]>();
  let notStarted = false;
  for (const p of versions) {
    validateProfile(p);
    if (p.disclosedOn > query.knownBy) continue;
    if ('fund' in query && (!sameFund(query.fund, p.fund) || query.currency !== p.currency))
      continue;
    if (p.inception > query.on) {
      if ('fund' in query || p.name === query.name) notStarted = true;
      continue;
    }
    if (p.effectiveOn > query.on) continue;
    const key = JSON.stringify([fundIdentity(p.fund), p.currency, p.parentId]);
    const group = groups.get(key) ?? [];
    group.push(p);
    groups.set(key, group);
  }
  const candidates: FundProfile[] = [];
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        b.effectiveOn.localeCompare(a.effectiveOn) || b.disclosedOn.localeCompare(a.disclosedOn)
    );
    const latest = group[0];
    const current: FundProfile[] = [];
    for (const p of group) {
      if (p.effectiveOn !== latest.effectiveOn || p.disclosedOn !== latest.disclosedOn) break;
      current.push(p);
    }
    // Match the display name at the group level. A name lookup must not conceal
    // competing latest disclosures of the same identity and silently choose fees.
    if (!('name' in query) || current.some((p) => p.name === query.name))
      candidates.push(...current);
  }
  if (!candidates.length)
    return { status: notStarted ? 'not-incepted' : 'missing', profile: null } as const;
  if (candidates.length !== 1) return { status: 'ambiguous', profile: null, candidates } as const;
  return { status: 'available', profile: candidates[0] } as const;
}
