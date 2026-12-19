import { fundDay } from './fund-observation.mts';
import {
  check,
  label,
  publication,
  validateProfile,
  type FundProfile,
  type Publication
} from './research-profile.mts';
import { vintage } from './disclosures.mts';
import { readMarketCalendar, type MarketSession } from './market-calendar.mts';
export type MonthEndPE = Publication & {
  index: '000300.SH';
  metric: 'PE-TTM';
  observedOn: string;
  aggregation: string | null;
  lossTreatment: string | null;
  value: number | null;
};
export function readCsi300PE({
  knownBy,
  months = 60,
  calendar,
  observations
}: {
  knownBy: string;
  months?: number;
  calendar: readonly MarketSession[];
  observations: readonly MonthEndPE[];
}) {
  check(
    fundDay(knownBy) &&
      Number(knownBy.slice(0, 4)) > 5 &&
      Number.isInteger(months) &&
      months > 0 &&
      months <= 60
  );
  const end = new Date(knownBy.slice(0, 7) + '-01T00:00:00Z');
  const start = new Date(end);
  start.setUTCMonth(start.getUTCMonth() - months);
  const sessions = readMarketCalendar(
    {
      market: 'SSE',
      from: start.toISOString().slice(0, 10),
      through: new Date(+end - 86400000).toISOString().slice(0, 10),
      knownAt: knownBy + 'T23:59:59.999+08:00'
    },
    calendar
  );
  const byDay = new Map<string, MonthEndPE[]>();
  for (const r of observations) {
    check(
      r.index === '000300.SH' &&
        r.metric === 'PE-TTM' &&
        fundDay(r.observedOn) &&
        r.observedOn <= r.disclosedOn
    );
    check(
      (r.aggregation === null || label(r.aggregation)) &&
        (r.lossTreatment === null || label(r.lossTreatment)) &&
        (r.value === null || Number.isFinite(r.value))
    );
    const group = byDay.get(r.observedOn) ?? [];
    group.push(r);
    byDay.set(r.observedOn, group);
  }
  const monthEnds = new Map<string, (typeof sessions)[number] | null>();
  for (const s of sessions) {
    const month = s.day.slice(0, 7);
    if (!monthEnds.has(month)) monthEnds.set(month, null);
    if (s.status !== 'closed') monthEnds.set(month, s.session ? s : null);
  }
  const evidence = Array.from(monthEnds, ([month, day]) => {
    const selected = vintage(day ? (byDay.get(day.day) ?? []) : [], knownBy);
    return {
      month,
      session: day?.session ?? null,
      ...selected,
      status: !day ? 'unknown-calendar' : selected.row?.value === null ? 'missing' : selected.status
    };
  });
  const groups = new Map<string, string[]>();
  for (const e of evidence) {
    if (e.status !== 'available' || !e.row) continue;
    const r = e.row;
    const key = JSON.stringify([r.source, r.revision, r.aggregation, r.lossTreatment]);
    const list = groups.get(key) ?? [];
    list.push(e.month);
    groups.set(key, list);
  }
  return {
    knownBy,
    months,
    evidence,
    coveredMonths: evidence.filter((e) => e.status === 'available').length,
    groups: Array.from(groups.values())
  };
}
export type IndexWeights = Publication & {
  index: string;
  effectiveOn: string;
  through: string;
  denominator: string | null;
  coverage: 'complete' | 'top-ten' | 'unknown';
  unit: 'percent' | 'fraction';
  holdings: readonly { security: string; market: string; name: string; weight: number | null }[];
};
export function readIndexWeights(
  query: { profile: FundProfile; on: string; knownBy: string },
  versions: readonly IndexWeights[]
) {
  const { profile, on, knownBy } = query;
  check(fundDay(on) && fundDay(knownBy) && on <= knownBy);
  validateProfile(profile);
  check(
    profile.disclosedOn <= knownBy &&
      profile.inception <= on &&
      profile.effectiveOn <= on &&
      label(profile.trackingIndex)
  );
  const eligible = versions.filter((v) => {
    if (v.index !== profile.trackingIndex) return false;
    publication(v);
    check(fundDay(v.effectiveOn) && fundDay(v.through) && v.effectiveOn <= v.through);
    return v.disclosedOn <= knownBy && v.effectiveOn <= on;
  });
  for (const v of eligible) {
    check(
      ['complete', 'top-ten', 'unknown'].includes(v.coverage) &&
        (v.unit === 'percent' || v.unit === 'fraction')
    );
    check(v.denominator === null || label(v.denominator));
    const ids = new Set();
    for (const r of v.holdings) {
      check(
        label(r.market) &&
          label(r.name) &&
          label(r.security) &&
          r.security.endsWith('.' + r.market) &&
          !ids.has(r.security)
      );
      ids.add(r.security);
      check(
        r.weight === null ||
          (Number.isFinite(r.weight) &&
            r.weight >= 0 &&
            r.weight <= (v.unit === 'percent' ? 100 : 1))
      );
    }
  }
  eligible.sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
  const latest = vintage(
    eligible.filter((v) => v.effectiveOn === eligible[0].effectiveOn),
    knownBy
  );
  if (latest.row && latest.row.through < on)
    return { status: 'missing', row: null, history: latest.history } as const;
  return latest;
}
