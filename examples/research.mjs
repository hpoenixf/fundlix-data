import {
  selectFundProfile,
  readFundSeries,
  readFxSeries,
  readCsi300PE,
  readIndexWeights,
  readMarketCalendar,
  readChinaCpi,
  readConsumption,
  readWage,
  mapWindCloses,
  readNavDisclosures
} from '@fundlix/data';
import {
  profile,
  sibling,
  knownBy,
  year,
  fundRows,
  listedProfile,
  listedPrice,
  levels,
  fxQuery,
  rates,
  calendar,
  observations,
  files,
  cpi,
  spending,
  wage,
  windQuery,
  wind,
  publication
} from './research-inputs.mjs';
const shares = [profile, sibling].map(({ fund, currency }) =>
  selectFundProfile({ fund, currency, on: year.through, knownBy }, [profile, sibling])
);
const raw = readFundSeries(year, fundRows, levels);
const period = { from: '2025-11-28', through: '2025-11-30', knownAt: '2026-02-01T00:00:00Z' };
const disclosures = [profile.fund, { market: 'SSE', code: '999990', shareClass: null }].map(
  (fund, i) => {
    const publishedAt = i ? '2025-11-28T12:00:00Z' : '2025-12-01T03:00:00Z';
    return readNavDisclosures({ ...period, fund }, [
      {
        ...publication('manager', publishedAt.slice(0, 10)),
        publishedAt,
        fund,
        valuationDay: period.from,
        rule: i ? 'same evening' : null
      }
    ]);
  }
);
console.log(
  JSON.stringify(
    {
      synthetic: true,
      shares,
      series: raw.series.map(({ metric, days }) => ({
        metric,
        records: days.filter((d) => d.history.length),
        gaps: days.filter((d) => !d.row).length
      })),
      listedMarketPrice: readFundSeries({ ...year, profile: listedProfile }, [listedPrice], [])
        .series.find(({ metric }) => metric === 'raw-price').days.at(-1).row,
      benchmark: raw.benchmark.filter((d) => d.history.length),
      closingDay: raw.benchmark.at(-1),
      fx: readFxSeries(fxQuery, rates),
      pe: readCsi300PE({ knownBy: '2026-01-15', calendar, observations }),
      index: readIndexWeights({ profile, on: '2025-12-31', knownBy }, files),
      wind: mapWindCloses(windQuery, wind),
      calendar: ['SSE', 'NYSE'].map((market) =>
        readMarketCalendar({ ...period, market }, calendar)
      ),
      disclosures,
      cpi: ['2026-01-10', '2026-01-21'].map((day) => readChinaCpi('2025-12', day, cpi)),
      spending: readConsumption({ ...spending, knownBy }, [spending]),
      wage: readWage({ ...wage, knownBy }, [wage])
    },
    null,
    2
  )
);
