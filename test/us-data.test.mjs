import test from 'node:test';
import assert from 'node:assert/strict';
import { readCpiU, readFredDgs10, readSofr, readUsClose, compareUsCloses } from '../src/index.mts';

const day = '2025-01-02';
const secret = 'fixture-private';
const options = (body, status = 200) => ({
  apiKey: secret,
  fetchImpl: async () => Response.json(body, { status })
});
const fred = (value = '4.50', date = day) => ({
  count: 1,
  observations: [{ date, value, realtime_start: '2025-01-06', realtime_end: '2025-01-06' }]
});
const alpha = {
  'Meta Data': { '2. Symbol': 'SPY', '5. Time Zone': 'US/Eastern' },
  'Time Series (Daily)': { [day]: { '4. close': '501.2300' } }
};
const twelve = {
  status: 'ok',
  meta: {
    symbol: 'SPY',
    interval: '1day',
    currency: 'USD',
    exchange_timezone: 'America/New_York',
    mic_code: 'ARCX'
  },
  values: [{ datetime: day, close: '501.23' }]
};
test('FRED constrains dates and vintage, keeps observation and retrieval separate', async () => {
  let seen;
  const r = await readFredDgs10(day, {
    apiKey: secret,
    vintage: '2025-01-06',
    fetchImpl: async (url, init) => {
      seen = new URL(url);
      assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store');
      return Response.json(fred());
    }
  });
  assert.equal(seen.origin, 'https://api.stlouisfed.org');
  for (const [k, v] of Object.entries({
    series_id: 'DGS10',
    observation_start: day,
    observation_end: day,
    realtime_start: '2025-01-06',
    realtime_end: '2025-01-06',
    api_key: secret
  }))
    assert.equal(seen.searchParams.get(k), v);
  assert.equal(r.value, '4.50');
  assert.equal(r.observedOn, day);
  assert.equal(r.vintage, '2025-01-06');
  assert.ok(r.retrievedAt);
  assert.equal(JSON.stringify(r).includes(secret), false);
  assert.equal((await readFredDgs10(day, options(fred('.')))).status, 'missing');
  assert.equal((await readFredDgs10(day, options(fred('0')))).value, '0');
  assert.equal(
    (await readFredDgs10(day, options(fred('3', '2025-01-03')))).status,
    'invalid-response'
  );
  assert.equal(
    (await readFredDgs10(day, { ...options(fred()), vintage: '2025-01-07' })).status,
    'invalid-response'
  );
});
test('FRED rejects contradictory response envelope even when observations appear valid', async (t) => {
  const envelope = {
    observation_start: day, observation_end: day, units: 'lin', output_type: 1, offset: 0,
    realtime_start: '2025-01-06', realtime_end: '2025-01-06', ...fred()
  };
  const query = body => readFredDgs10(day, { ...options(body), vintage: '2025-01-06' });
  assert.equal((await query(envelope)).status, 'available');
  assert.equal((await query({ ...envelope, count: 0, observations: [] })).status, 'missing');
  for (const [name, patch] of [
    ['percentage change unit', { units: 'pch' }],
    ['wrong response type', { output_type: 2 }],
    ['nonzero offset', { offset: 1 }],
    ['wrong bounds absent row', { observation_start: '2025-01-01', count: 0, observations: [] }],
    ['wrong vintage', { realtime_start: '2025-01-07', realtime_end: '2025-01-07' }],
    ['incomplete vintage interval', { realtime_end: null }]
  ]) {
    await t.test(name, async () => {
      const result = await query({ ...envelope, ...patch });
      assert.equal(result.status, 'invalid-response');
      assert.equal(result.value, null);
      assert.equal(result.retrievedAt, null);
    });
  }
  const mismatch = await readFredDgs10(day, options({ ...envelope, realtime_start: '2025-01-07', realtime_end: '2025-01-07' }));
  assert.equal(mismatch.status, 'invalid-response');
  assert.equal((await query(fred())).value, '4.50');
});
test('NY Fed SOFR matches type and effective date', async () => {
  const row = { type: 'SOFR', effectiveDate: day, percentRate: 4.25 };
  const r = await readSofr(day, options({ refRates: [row] }));
  assert.equal(r.value, '4.25');
  assert.equal((await readSofr(day, options({ refRates: [] }))).status, 'missing');
  for (const rows of [
    [row, row],
    [{ ...row, type: 'EFFR' }],
    [{ ...row, effectiveDate: '2025-01-03' }]
  ])
    assert.equal((await readSofr(day, options({ refRates: rows }))).status, 'invalid-response');
});
test('invalid input, missing credentials and cancellation do not dispatch', async () => {
  let calls = 0;
  const opt = {
    fetchImpl: async () => {
      calls++;
      throw Error(secret);
    }
  };
  assert.equal((await readFredDgs10(day, opt)).status, 'forbidden');
  assert.equal(
    (await readFredDgs10(day, { ...opt, apiKey: secret, signal: AbortSignal.abort() })).status,
    'cancelled'
  );
  await assert.rejects(readSofr('2025-02-29', opt), { code: 'FUND_DATA_INVALID_DATE' });
  await assert.rejects(readFredDgs10(day, { ...opt, vintage: '2024-01-01' }), {
    code: 'FUND_DATA_INVALID_RANGE'
  });
  await assert.rejects(readUsClose('twelvedata', 'SPY&apikey=x', day, { ...opt, apiKey: secret }), {
    code: 'FUND_DATA_INVALID_CONTRACT'
  });
  const c = await compareUsCloses('IBM', day, { alphaVantageKey: secret, ...opt });
  assert.equal(c.status, 'incomplete');
  assert.equal(calls, 0);
});
test('exact unadjusted close comparison keeps gaps and decimal differences', async () => {
  const read = async (a, b) =>
    compareUsCloses('SPY', day, {
      alphaVantageKey: secret,
      twelveDataKey: secret,
      fetchImpl: async (url, init) => {
        const u = new URL(url);
        if (u.hostname === 'www.alphavantage.co') {
          assert.equal(u.searchParams.get('function'), 'TIME_SERIES_DAILY');
          return Response.json(a);
        }
        assert.equal(u.hostname, 'api.twelvedata.com');
        assert.equal(u.searchParams.get('adjust'), 'none');
        assert.equal(u.searchParams.get('start_date'), day);
        assert.equal(u.searchParams.get('end_date'), '2025-01-03');
        assert.equal(init.headers.Authorization, 'apikey ' + secret);
        return Response.json(b);
      }
    });
  const r = await read(alpha, twelve);
  assert.equal(r.status, 'match');
  assert.equal(r.difference, '0');
  assert.equal(JSON.stringify(r).includes(secret), false);
  const mismatch = await read(alpha, {
    ...twelve,
    values: [{ datetime: day, close: '501.230001' }]
  });
  assert.equal(mismatch.status, 'conflict');
  assert.equal(mismatch.difference, '0.000001');
  assert.equal((await read(alpha, { ...twelve, values: [] })).status, 'incomplete');
});
test('invalid identities, duplicates, malformed records and limits fail closed', async () => {
  for (const x of [
    { ...twelve, values: [...twelve.values, ...twelve.values] },
    ...[
      { currency: 'EUR' },
      { symbol: 'VOO' },
      { exchange_timezone: 'Asia/Shanghai' },
      { interval: '1h' },
      { mic_code: 'XLON' }
    ].map((m) => ({ ...twelve, meta: { ...twelve.meta, ...m } }))
  ]) {
    assert.equal(
      (await readUsClose('twelvedata', 'SPY', day, options(x))).status,
      'invalid-response'
    );
  }
  for (const [body, status, expected] of [
    [{}, 429, 'rate-limited'],
    [{}, 401, 'forbidden'],
    [{ code: 429, status: 'error' }, 200, 'rate-limited'],
    [{ padding: 'x'.repeat(131073) }, 200, 'invalid-response']
  ]) {
    const r = await readUsClose('twelvedata', 'IBM', day, options(body, status));
    assert.equal(r.status, expected);
    assert.equal(r.value, null);
  }
  assert.equal(
    (await readUsClose('alphavantage', 'IBM', day, options({ Information: 'rate limit reached' })))
      .status,
    'rate-limited'
  );
  assert.equal(
    (await readUsClose('alphavantage', 'IBM', day, options(alpha))).status,
    'invalid-response'
  );
  const fail = await readFredDgs10(day, {
    apiKey: secret,
    fetchImpl: async (url) => {
      throw Error(url);
    }
  });
  assert.equal(fail.status, 'unavailable');
  assert.equal(JSON.stringify(fail).includes(secret), false);
});

test('Twelve Data honours exclusive end across leap days and rejects previous sessions', async () => {
  let uri;
  const r = await readUsClose('twelvedata', 'SPY', '2024-02-29', {
    apiKey: secret,
    fetchImpl: async (url) => {
      uri = new URL(url);
      return Response.json({ ...twelve, values: [{ datetime: '2024-02-28', close: '490' }] });
    }
  });
  assert.equal(uri.searchParams.get('end_date'), '2024-03-01');
  assert.equal(r.status, 'invalid-response');
  const noData = await readUsClose(
    'twelvedata',
    'SPY',
    day,
    options({ status: 'error', code: 400, message: 'No data is available for this date' }, 400)
  );
  assert.equal(noData.status, 'missing');
  assert.equal(noData.observedOn, null);
});
test('CPI-U requests the exact historical year once without credentials and selects only the requested month', async () => {
  const seen = [];
  const result = await readCpiU('2019-01', { fetchImpl: async (url, init) => {
    seen.push({ url, method: init.method, body: JSON.parse(init.body), headers: init.headers,
      redirect: init.redirect, credentials: init.credentials, cache: init.cache });
    return Response.json({ status: 'REQUEST_SUCCEEDED', Results: { series: [{
      seriesID: 'CUUR0000SA0', data: [
        { year: '2019', period: 'M02', value: '252.776' },
        { year: '2019', period: 'M01', value: '251.712' }
      ]
    }] } });
  } });
  assert.deepEqual(seen, [{
    url: 'https://api.bls.gov/publicAPI/v1/timeseries/data/', method: 'POST',
    body: { seriesid: ['CUUR0000SA0'], startyear: '2019', endyear: '2019' },
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    redirect: 'error', credentials: 'omit', cache: 'no-store'
  }]);
  assert.equal(result.source, seen[0].url);
  assert.equal(result.status, 'available');
  assert.equal(result.value, '251.712');
  assert.equal(result.observedMonth, '2019-01');
});

test('CPI-U excludes annual averages and duplicated observations', async () => {
  const row = { year: '2025', period: 'M01', value: '310.010' };
  const input = (data, seriesID = 'CUUR0000SA0') =>
    options({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID, data }] } });
  const r = await readCpiU(
    '2025-01',
    input([{ ...row, period: 'M13' }, row])
  );
  assert.equal(r.value, row.value);
  assert.equal(r.observedMonth, '2025-01');
  assert.equal((await readCpiU('2025-01', input([row, row]))).status, 'invalid-response');
  assert.equal((await readCpiU('2025-01', input([row], 'other'))).status, 'invalid-response');
  assert.equal((await readCpiU('2025-02', input([row]))).status, 'missing');
  await assert.rejects(readCpiU('2025-13', input([])), { code: 'FUND_DATA_INVALID_DATE' });
});

test('CPI-U rejects malformed month identities instead of claiming verified absence', async (t) => {
  const input = (data) => options({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID: 'CUUR0000SA0', data }] } });
  const row = { year: '2025', period: 'M01', value: '310.010' };
  for (const [name, rows] of [
    ['empty row', [{}]],
    ['different year only', [{ ...row, year: '2024' }]],
    ['different year beside requested month', [row, { ...row, year: '2024' }]],
    ['numeric year', [{ ...row, year: 2025 }]],
    ['impossible year', [{ ...row, year: '0000' }]],
    ['invalid month', [{ ...row, period: 'M14' }]],
    ['un-padded month', [{ ...row, period: 'M1' }]],
    ['malformed unrelated row', [row, { ...row, year: '2024', period: 'M00' }]]
  ]) {
    await t.test(name, async () => {
      const result = await readCpiU('2025-01', input(rows));
      assert.equal(result.status, 'invalid-response');
      assert.equal(result.value, null);
      assert.equal(result.observedMonth, null);
      assert.equal(result.retrievedAt, null);
    });
  }
  for (const rows of [[], [{ ...row, period: 'M13' }]]) {
    const result = await readCpiU('2025-01', input(rows));
    assert.equal(result.status, 'missing');
    assert.equal(result.value, null);
    assert.ok(result.retrievedAt);
  }
});

test('tolerance must be explicit and the absolute USD difference is never rounded away', async () => {
  const transport = {
    alphaVantageKey: secret,
    twelveDataKey: secret,
    fetchImpl: async (url) =>
      Response.json(
        url.includes('alphavantage.co')
          ? alpha
          : { ...twelve, values: [{ datetime: day, close: '501.23001' }] }
      )
  };
  const strict = await compareUsCloses('SPY', day, transport);
  assert.equal(strict.status, 'conflict');
  assert.equal(strict.tolerance, '0');
  const accepted = await compareUsCloses('SPY', day, { ...transport, tolerance: '0.00001' });
  assert.equal(accepted.status, 'match');
  assert.equal(accepted.difference, '0.00001');
  await assert.rejects(compareUsCloses('SPY', day, { ...transport, tolerance: '-1' }), {
    code: 'FUND_DATA_INVALID_TOLERANCE'
  });
});

test('FRED keeps publication gaps, revised vintages and provider refusals distinct', async () => {
  const revised = {
    count: 1,
    observations: [
      { date: day, value: '4.51', realtime_start: '2025-01-07', realtime_end: '2025-01-07' }
    ]
  };
  const earlier = await readFredDgs10(day, { ...options(fred()), vintage: '2025-01-06' });
  const later = await readFredDgs10(day, { ...options(revised), vintage: '2025-01-07' });
  assert.deepEqual([earlier.value, later.value], ['4.50', '4.51']);
  const gap = await readFredDgs10(day, options({ count: 0, observations: [] }));
  assert.equal(gap.status, 'missing');
  assert.equal(gap.value, null);
  const limited = await readFredDgs10(day, options({}, 429));
  assert.equal(limited.status, 'rate-limited');
  assert.equal(limited.value, null);
  const old = await readFredDgs10(day, options(fred('4.50', '2024-12-31')));
  assert.equal(old.status, 'invalid-response');
  assert.equal(old.value, null);
});

test('a New York day bar is not a confirmed historical close before the next local day', async (t) => {
  // Synthetic bars: agree on a number but offer no evidence that it is final.
  // No vendor calls, real keys, or exchange closing-hour assumptions.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2025-01-02T16:00:00Z') });
  let calls = 0;
  const fetchImpl = async url => {
    calls++;
    return Response.json(url.includes('alphavantage') ? alpha : twelve);
  };
  for (const clock of ['2025-01-02T16:00:00Z', '2025-01-03T04:59:59.999Z', '2025-07-02T03:59:59.999Z']) {
    t.mock.timers.setTime(Date.parse(clock));
    const nyDay = clock.includes('-07-') ? '2025-07-01' : day;
    for (const on of [nyDay, '2025-12-31']) {
      for (const provider of ['alphavantage', 'twelvedata']) {
        for (const apiKey of [secret, undefined]) {
          const result = await readUsClose(provider, 'SPY', on, { apiKey, fetchImpl });
          assert.equal(result.status, 'missing');
          assert.equal(result.reason, 'historical-only');
          assert.deepEqual([result.value, result.observedOn, result.retrievedAt], [null, null, null]);
        }
      }
      for (const keys of [{}, {alphaVantageKey: secret, twelveDataKey: secret}]) {
        const result = await compareUsCloses('SPY', on, { ...keys, fetchImpl });
        assert.deepEqual(result, {status: 'incomplete', reason: 'historical-only', tolerance: '0',
          difference: null, left: null, right: null});
      }
    }
  }
  assert.equal(calls, 0);
  // Midnight opens eligibility for a read; it never guarantees a bar exists.
  t.mock.timers.setTime(Date.parse('2025-07-02T04:00:00Z'));
  assert.equal((await readUsClose('twelvedata', 'SPY', '2025-07-01', {
    apiKey: secret, fetchImpl: async () => Response.json({...twelve, values: []})
  })).status, 'missing');
  t.mock.timers.setTime(Date.parse('2025-01-03T05:00:00Z'));
  assert.equal((await readUsClose('alphavantage','SPY',day,{fetchImpl})).status, 'forbidden');
  assert.equal((await compareUsCloses('SPY', day, {
    alphaVantageKey: secret, twelveDataKey: secret, fetchImpl
  })).status, 'match');
  assert.equal(calls, 2);
});
