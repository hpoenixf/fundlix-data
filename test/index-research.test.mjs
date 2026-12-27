import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readFundSeries,
  compareFundColumnBasis,
  readFxSeries,
  readCsi300PE,
  readIndexWeights,
  mapWindCloses,
  readMarketCalendar,
  readNavDisclosures
} from '../src/index.mts';
import {
  profile,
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
  session,
  publication,
  windQuery,
  wind
} from '../examples/research-inputs.mjs';

test('full calendar year preserves raw values, event units and separate missing boundaries', () => {
  const result = readFundSeries(year, fundRows, levels);
  const [nav, price, adjusted, cash, split, factor] = result.series;
  assert.equal(nav.days.length, 365);
  assert.equal(nav.days[0].status, 'missing');
  assert.equal(nav.days.at(-1).row.value, 102);
  assert.ok(price.days.every(d => d.status === 'missing' && d.row === null));
  assert.equal(adjusted.days.at(-1).row.adjustment, null);
  assert.equal(cash.days.at(-1).row.unit, 'per-ten-shares');
  assert.equal(split.days.find((x) => x.row).row.direction, 'new-per-old');
  assert.equal(factor.days.find((x) => x.row).row.value, 0.5);
  assert.equal(result.benchmark.at(-1).status, 'missing');
  assert.equal(result.benchmark.at(-2).row.currency, 'USD');
  const revised = readFundSeries({ ...year, knownBy: '2026-02-04' }, fundRows, levels);
  assert.deepEqual(
    revised.series[0].days.at(-1).history.map((r) => r.value),
    [103, 102]
  );
  assert.throws(() => readFundSeries(year, [], [{ ...levels[0], id: profile.trackingIndex }]));
});
test('unit NAV cannot silently switch the currency of the selected share class', () => {
  const [first, last] = fundRows;
  const usd = { ...last, currency: 'USD' };
  const invalid = { code: 'FUND_DATA_INVALID_CONTRACT' };
  for (const rows of [[usd], [first, usd], [usd, first]]) {
    assert.throws(() => readFundSeries(year, rows, levels), invalid);
  }
  // The old contract requires explicit three-letter currencies on both sides.
  for (const currency of [null, undefined, 'unknown']) {
    assert.throws(() => readFundSeries(year, [{ ...last, currency }], []), invalid);
    assert.throws(() => readFundSeries({ ...year, profile: { ...profile, currency } }, [last], []), invalid);
  }
  const reported = (result, metric) => result.series.find(s => s.metric === metric).days.find(d => d.row).row;
  const cash = { ...fundRows.find(r => r.metric === 'cash-distribution'), currency: 'USD' };
  const price = { ...listedPrice, currency: 'USD' };
  const cny = readFundSeries(year, [last, cash], levels);
  assert.deepEqual(reported(cny, 'unit-nav'), last);
  assert.deepEqual(reported(cny, 'cash-distribution'), cash);
  const listed = readFundSeries({ ...year, profile: listedProfile }, [price], []);
  assert.deepEqual(reported(listed, 'raw-price'), price);
  assert.equal(cny.benchmark.find(d => d.row).row.currency, 'USD');
  const dollars = readFundSeries({ ...year, profile: { ...profile, currency: 'USD' } }, [usd], []);
  assert.deepEqual(reported(dollars, 'unit-nav'), usd);
});

test('an unlisted OTC share has NAV, not the target ETF market price', () => {
  const feeder = { ...profile, targetEtf: listedProfile.fund };
  const query = { ...year, profile: feeder };
  const quotedAsFeeder = { ...listedPrice, fund: feeder.fund };
  const invalid = { code: 'FUND_DATA_INVALID_CONTRACT' };
  for (const p of [profile, feeder]) {
    assert.throws(() => readFundSeries({ ...year, profile: p }, [quotedAsFeeder], []), invalid);
  }
  assert.throws(() => readFundSeries(query, [listedPrice], []), invalid);
  const priceOnLastDay = (q, rows) =>
    readFundSeries(q, rows, []).series.find(s => s.metric === 'raw-price').days.at(-1);
  const missing = priceOnLastDay(query, [{ ...quotedAsFeeder, value: null }]);
  assert.equal(missing.status, 'missing');
  assert.equal(missing.row.value, null);
  assert.equal(priceOnLastDay(query, []).row, null);
  assert.deepEqual(priceOnLastDay({ ...year, profile: listedProfile }, [listedPrice]).row, listedPrice);
  const rows = readFundSeries(query, fundRows, []).series;
  assert.equal(rows.find(s => s.metric === 'unit-nav').days.at(-1).row.value, 102);
  assert.equal(rows.find(s => s.metric === 'cash-distribution').days.at(-1).row.value, 3);
});

test('a zero raw market price is not an available fund observation', () => {
  const q = { ...year, profile: listedProfile };
  const read = (row) => readFundSeries(q, [row], []).series.find(s => s.metric === 'raw-price').days.at(-1);
  const zero = { ...listedPrice, value: 0 };
  const invalid = { code: 'FUND_DATA_INVALID_CONTRACT' };
  assert.throws(() => read(zero), invalid);
  assert.throws(() => compareFundColumnBasis(
    { kind: 'fund-record', profile: listedProfile, row: zero },
    { kind: 'fund-record', profile: listedProfile, row: listedPrice },
    year.knownBy
  ), invalid);
  assert.equal(read({ ...listedPrice, value: null }).status, 'missing');
  assert.deepEqual(read(listedPrice).row, listedPrice);
});

test('benchmark points cannot silently change the disclosed index currency', () => {
  const [usd] = levels;
  const read = (benchmark, rows) =>
    readFundSeries({ ...year, profile: { ...profile, benchmark } }, [], rows);
  const cny = { ...usd, currency: 'CNY' };
  // The same synthetic index ID and return basis do not make two currency variants comparable.
  assert.throws(() => read(profile.benchmark, [cny]), { code: 'FUND_DATA_INVALID_CONTRACT' });
  assert.throws(() => read(profile.benchmark, [usd, { ...levels[1], currency: 'CNY' }]),
    { code: 'FUND_DATA_INVALID_CONTRACT' });

  // The benchmark's disclosed denomination is distinct from the share class and
  // from a benchmark's original currency before its publisher converted it.
  const converted = { ...profile.benchmark, currency: 'CNY', originalCurrency: 'USD', alreadyConverted: true };
  assert.throws(() => read(converted, [usd]), { code: 'FUND_DATA_INVALID_CONTRACT' });
  for (const [contract, points] of [[profile.benchmark, usd], [converted, cny],
    [{ ...profile.benchmark, currency: null }, usd]]) {
    const r = read(contract, [points]);
    const day = r.benchmark.find(({ day }) => day === points.observedOn);
    assert.equal(day.status, 'available');
    assert.equal(day.row.currency, points.currency);
    assert.equal(day.row.value, points.value);
    assert.equal(r.profile.benchmark.currency, contract.currency);
  }
});

test('composite preserves constituents without synthesizing a benchmark', () => {
  const benchmark = {
    text: 'Demo composite',
    id: null,
    basis: 'composite',
    currency: null,
    components: [{ id: 'A', weightPercent: null, effectiveOn: year.from, through: null }]
  };
  const r = readFundSeries({ ...year, profile: { ...profile, benchmark } }, [], []);
  assert.equal(r.benchmark, null);
  assert.deepEqual(r.profile.benchmark, benchmark);
});
test('FX preserves original direction, scaling and gaps including delayed disclosures', () => {
  const inverse = { ...rates[0], pair: 'CNY/USD', baseUnits: 1, value: 0.14 };
  const corrected = { ...rates[0], disclosedOn: '2026-02-02', revision: 'v2', value: 703 };
  const all = [...rates, inverse, corrected];
  const read = (patch) => readFxSeries({ ...fxQuery, ...patch }, all);
  assert.equal(read({}).days[0].row, null);
  assert.equal(read({}).days[1].row.value, 702);
  assert.equal(read({}).days[1].row.baseUnits, 100);
  assert.equal(read({ knownBy: '2026-02-03' }).days[1].history.length, 2);
  assert.equal(read({ knownBy: '2026-01-01' }).days[1].row, null);
  assert.equal(read({ pair: 'CNY/USD' }).days[1].row.value, 0.14);
  assert.equal(read({ usage: 'fund-conversion' }).days[1].row, null);
  assert.equal(
    read({ profile: { ...profile, currency: 'USD', benchmark: null, fx: null } }).alreadyConverted,
    null
  );
  const converted = read({
    profile: {
      ...profile,
      benchmark: { ...profile.benchmark, currency: 'CNY', alreadyConverted: true }
    }
  });
  assert.deepEqual(
    [converted.originalCurrency, converted.disclosedCurrency, converted.alreadyConverted],
    ['USD', 'CNY', true]
  );
});
test('fund conversion requires the disclosed rate-type label without guessing aliases', () => {
  const rate = { ...rates[0], usage: 'fund-conversion' };
  const query = { ...fxQuery, usage: rate.usage };
  const select = (q, rows) => readFxSeries(q, rows).days.at(-1);
  for (const [required, quoted] of [
    ['closing-mid', 'central-parity'],
    ['manager-source-A', 'provider-source-B'],
    ['published-mid', 'Published-Mid']
  ]) {
    // Isolate rate type: currency pair, scale, fixing time and zone are the same.
    const q = { ...query, rateType: quoted, profile: { ...profile, fx: { ...profile.fx, rateType: required } } };
    const observation = { ...rate, fixing: profile.fx.fixing, rateType: quoted };
    const later = { ...observation, disclosedOn: '2026-02-02', revision: 'v2', value: 703 };
    const original = select(q, [observation, later]);
    assert.equal(original.status, 'missing');
    assert.equal(original.row, null);
    assert.deepEqual(original.history, [observation]);
    const revised = select({ ...q, knownBy: later.disclosedOn }, [observation, later]);
    assert.equal(revised.row, null);
    assert.deepEqual(revised.history, [later, observation]);
    assert.equal(select(q, [observation, { ...observation, revision: 'other' }]).status, 'ambiguous');
    const blank = { ...observation, value: null };
    assert.deepEqual(select(q, [blank]).row, blank);
    const compatible = { ...observation, rateType: required };
    assert.deepEqual(select({ ...q, rateType: required }, [compatible]).row, compatible);
  }
  for (const usage of ['reference', 'unknown']) {
    const observation = { ...rates[0], usage };
    assert.deepEqual(select({ ...fxQuery, usage }, [observation]).row, observation);
  }
  for (const fx of [null, { ...profile.fx, rateType: null }]) {
    const unknown = { ...query, profile: { ...profile, fx } };
    assert.deepEqual(select(unknown, [rate]).row, rate);
  }
});

const pe = (patch) => readCsi300PE({ knownBy: '2026-01-15', calendar, observations, ...patch });
test('CSI 300 requires calendar confirmation through month end and preserves negative values', () => {
  const r = pe({});
  assert.equal(r.evidence.length, 60);
  assert.equal(r.coveredMonths, 2);
  assert.equal(r.evidence.at(-2).session.day, '2025-11-28');
  assert.equal(
    pe({ calendar: calendar.filter((x) => x.day !== '2025-11-30') }).evidence.at(-2).status,
    'unknown-calendar'
  );
  assert.equal(
    pe({ observations: [{ ...observations[1], observedOn: '2025-12-15' }] }).coveredMonths,
    0
  );
  assert.equal(
    pe({ observations: [{ ...observations[1], value: -2 }] }).evidence.at(-1).row.value,
    -2
  );
  assert.equal(
    pe({ observations: [...observations, observations[1]] }).evidence.at(-1).status,
    'ambiguous'
  );
  assert.throws(() => pe({ observations: [{ ...observations[0], index: 'ETF' }] }));
});
test('corrected PE stays in its own source version and method', () => {
  const revised = [
    ...observations,
    {
      ...observations[1],
      aggregation: 'different',
      revision: 'v2',
      disclosedOn: '2026-01-20',
      value: 13
    }
  ];
  assert.equal(pe({ observations: revised }).evidence.at(-1).row.value, 11);
  const r = pe({ observations: revised, knownBy: '2026-01-20' });
  assert.equal(r.groups.length, 2);
  assert.equal(r.evidence.at(-1).history.length, 2);
});
test('as-of constituent files preserve source denominator, incomplete coverage and identity', () => {
  const read = (on, rows = files, cutoff = knownBy) =>
    readIndexWeights({ on, profile, knownBy: cutoff }, rows);
  const before = read('2025-12-31');
  assert.equal(before.row.holdings[0].weight, 4);
  assert.equal(before.row.coverage, 'top-ten');
  assert.equal(read('2026-01-05').row.holdings[0].name, 'Renamed');
  assert.equal(read('2025-03-01').row, null);
  const revised = {
    ...files[1],
    revision: 'v3',
    disclosedOn: '2026-02-03',
    denominator: 'equity-only',
    coverage: 'complete',
    holdings: [
      ...files[1].holdings,
      { security: 'ABC.HK', market: 'HK', name: 'Renamed', weight: 92 }
    ]
  };
  const rows = [...files, revised];
  assert.equal(read('2026-01-05', rows).row.coverage, 'unknown');
  const later = read('2026-01-05', rows, '2026-02-04');
  assert.equal(later.row.denominator, 'equity-only');
  assert.equal(later.row.holdings.length, 2);
  assert.equal(
    read('2026-01-06', [
      { ...files[0], through: '2026-06-30' },
      { ...files[1], through: '2026-01-05' }
    ]).row,
    null
  );
  assert.equal(read('2025-12-31', [files[1]]).status, 'missing');
});
test('Wind host projection preserves request-only identity, raw quotes and gaps on both markets', () => {
  for (const windCode of ['588200.SH', '159001.SZ']) {
    const q = {
      ...windQuery,
      windCode,
      endDate: '2026-07-01',
      retrievedAt: '2026-07-03T00:00:00.000Z'
    };
    const r = mapWindCloses(q, {
      ...wind,
      windCode,
      endDate: q.endDate,
      identityConfirmation: 'request-only',
      rows: [...wind.rows, { date: '2026-06-04', close: null }]
    });
    assert.equal(r.observations.length, 31);
    assert.deepEqual(
      r.observations.slice(0, 4).map((x) => x.value),
      ['1.25', null, '1.35', null]
    );
    assert.equal(r.observations[5].status, 'missing');
    assert.equal(r.observations[0].source.identityEvidence, 'request-only');
    assert.equal(r.observations[0].basis, 'close-unadjusted');
    assert.equal(r.observations[0].fund.market, windCode.endsWith('.SH') ? 'SSE' : 'SZSE');
  }
});
test('Wind 1d MATCH does not turn a same-Shanghai-day bar into a confirmed close', () => {
  const day = '2026-06-02';
  const query = { ...windQuery, beginDate: '2026-06-01', endDate: day };
  const projection = { ...wind, beginDate: query.beginDate, endDate: day,
    identityConfirmation: 'response-column',
    rows: [{ date: '2026-06-01', close: 1.2 }, { date: day, close: 1.25 }] };
  for (const retrievedAt of ['2026-06-01T16:00:00.000Z', '2026-06-02T02:00:00.000Z', '2026-06-02T15:59:59.999Z']) {
    const result = mapWindCloses({ ...query, retrievedAt }, projection);
    assert.equal(result.status, 'available', 'the preceding day remains present');
    assert.deepEqual(result.observations.map(row => [row.status, row.value]), [['available', '1.2'], ['missing', null]]);
    assert.deepEqual(result.unconfirmedCloseDays, [day]);
    const pending = result.observations[1];
    assert.equal(pending.basis, 'close-unadjusted');
    assert.equal(pending.source.identityEvidence, 'verified-response');
    assert.equal(pending.disclosedOn, null);
    assert.equal(pending.retrievedAt, retrievedAt);
  }
  const nextDay = mapWindCloses({ ...query, retrievedAt: '2026-06-02T16:00:00.000Z' }, projection);
  assert.equal(nextDay.observations[1].value, '1.25');
  assert.equal(nextDay.observations[1].disclosedOn, null);
  assert.equal(Object.hasOwn(nextDay, 'unconfirmedCloseDays'), false);
  const sameDay = { ...query, beginDate: day, retrievedAt: '2026-06-02T02:00:00.000Z' };
  const solo = { ...projection, beginDate: day, rows: [{ date: day, close: 1.25 }] };
  assert.equal(mapWindCloses(sameDay, solo).status, 'missing');
  for (const rows of [[], [{ date: day, close: null }]]) {
    const absent = mapWindCloses(sameDay, { ...solo, rows });
    assert.equal(absent.observations[0].value, null);
    assert.equal(Object.hasOwn(absent, 'unconfirmedCloseDays'), false);
  }
  assert.throws(() => mapWindCloses(sameDay, { ...solo, rows: [{ date: day, close: -1 }] }));
  assert.throws(() => mapWindCloses({ ...sameDay, retrievedAt: '2026-06-01T15:59:59.999Z' }, solo));
});
test('Wind rejects 32 days, duplicated dates, NAV, uncertain adjustments and mismatches', () => {
  for (const patch of [
    { endDate: '2026-07-02' },
    { windCode: '588200.OF' },
    { windCode: '588200.SH,159001.SZ' }
  ])
    assert.throws(() => mapWindCloses({ ...windQuery, ...patch }, wind));
  assert.equal(mapWindCloses(windQuery, { status: 'forbidden' }).status, 'forbidden');
  assert.equal(
    mapWindCloses(windQuery, { ...wind, windCode: '588200.SZ' }).status,
    'identity-mismatch'
  );
  assert.equal(
    mapWindCloses(windQuery, {
      ...wind,
      source: { provider: 'hithink', adjustment: 'forward-adjusted' }
    }).status,
    'unsupported-source'
  );
  for (const adjustment of [null, 'forward-adjusted'])
    assert.equal(
      mapWindCloses(windQuery, { ...wind, source: { ...wind.source, adjustment } }).status,
      'adjustment-unconfirmed'
    );
  assert.throws(() => mapWindCloses(windQuery, { ...wind, rows: [...wind.rows, wind.rows[0]] }));
  assert.throws(() =>
    mapWindCloses(windQuery, { ...wind, source: { ...wind.source, priceField: 'NAV' } })
  );
});
test('calendar uses published local sessions, temporary announcements and no weekday fallback', () => {
  const read = (day, market, rows, knownAt = '2026-12-31T10:00:00Z') =>
    readMarketCalendar({ market, from: day, through: day, knownAt }, rows)[0];
  const date = '2026-02-14';
  assert.equal(read(date, 'SSE', [session(date, 'closed')]).status, 'closed');
  assert.equal(read('2030-01-01', 'SSE', calendar).status, 'unknown');
  const early = read('2025-11-28', 'NYSE', calendar);
  assert.equal(early.session.closeLocal, '13:00');
  const offset = (day) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: read(day, 'NYSE', [session(day, 'open', 'NYSE')]).session.timeZone,
      hour: '2-digit'
    }).format(new Date(day + 'T16:00:00Z'));
  assert.notEqual(offset('2025-06-10'), offset('2025-12-10'));
  const rows = [
    session(date),
    session(date, 'closed', 'NYSE'),
    {
      ...session(date, 'closed'),
      revision: 'v2',
      disclosedOn: date,
      announcedAt: date + 'T08:00:00+08:00'
    }
  ];
  assert.equal(read(date, 'SSE', rows, date + 'T07:59:00+08:00').status, 'open');
  assert.equal(read(date, 'NYSE', rows, date + 'T07:59:00+08:00').status, 'closed');
  assert.equal(read(date, 'SSE', rows).status, 'closed');
});
test('QDII disclosure times are independent of trading sessions and unknown lag stays unknown', () => {
  const q = {
    fund: profile.fund,
    from: '2025-12-31',
    through: '2025-12-31',
    knownAt: '2026-01-05T02:00:00Z'
  };
  const row = {
    ...publication('nav', '2026-01-05'),
    fund: q.fund,
    valuationDay: q.from,
    publishedAt: '2026-01-05T10:01:00+08:00',
    rule: null
  };
  assert.equal(readNavDisclosures(q, [row])[0].records.length, 0);
  assert.equal(
    readNavDisclosures({ ...q, knownAt: '2026-01-05T02:01:00Z' }, [row])[0].records[0].rule,
    null
  );
});

test('Wind distinguishes an empty quote array from a malformed or missing host payload', () => {
  const empty = mapWindCloses(windQuery, { ...wind, rows: [] });
  assert.equal(empty.status, 'missing');
  assert.ok(empty.observations.length > 0);
  assert.ok(empty.observations.every((row) => row.status === 'missing' && row.value === null));
  for (const input of [null, { ...wind, rows: '' }, { ...wind, rows: null }, { ...wind, rows: {} }, { ...wind, rows: [null] }, { ...wind, rows: [false] }]) {
    assert.throws(() => mapWindCloses(windQuery, input), { code: 'FUND_DATA_INVALID_CONTRACT' });
  }
});
