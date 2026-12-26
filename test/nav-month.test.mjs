import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readHiThinkNavMonth as read,
  readHiThinkUnitNav,
  selectFundObservation
} from '../src/index.mts';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const options = {
  fund: { market: 'CN-OTC', code: '999990', shareClass: 'A' },
  thscode: '999990.SYN',
  currency: 'CNY',
  apiKey: 'synthetic-key',
  now: () => new Date('2026-12-19T01:00:00Z')
};
const row = { nav_date: Date.parse('2026-12-17T00:00:00+08:00'), unit_nav: 1.25, adj_nav: 2 };
const ok = (item) => Response.json({ code: 0, data: { item } });
test('monthly sequence controls the latest unit NAV when an undated snapshot has a different value', async () => {
  const calls = [];
  const result = await read({
    ...options,
    checkSnapshot: true,
    fetchImpl: async (url) => {
      calls.push(url);
      return calls.length === 1
        ? ok([{ nav_date: row.nav_date + 86400000, adj_nav: 99 }, row])
        : ok([{ thscode: options.thscode, unit_nav: 1.3 }]);
    }
  });
  assert.equal(calls[0].searchParams.get('range'), 'month');
  assert.equal(calls[1].searchParams.get('thscodes'), options.thscode);
  assert.equal(result.snapshot, 'unverified');
  assert.equal(result.latest.observedOn, '2026-12-17');
  assert.equal(result.latest.value, '1.25');
  assert.equal(result.observations[1].value, null);
  assert.equal(result.latest.source.identityEvidence, 'request-only');
  assert.equal(result.latest.disclosedOn, null);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-key/);
  const empty = await read({ ...options, fetchImpl: async () => ok([]) });
  assert.equal(empty.status, 'missing');
  assert.equal(
    (await read({ ...options, fetchImpl: async () => ok([row, row]) })).status,
    'invalid-response'
  );
  await assert.rejects(read({ ...options, thscode: '999990.SH' }), /INVALID_NAV_REQUEST/);
  assert.equal(
    (await readHiThinkUnitNav({ ...options, on: '2026-12-19', fetchImpl: async () => ok([row]) }))
      .status,
    'missing'
  );
  const cli = spawnSync(
    process.execPath,
    [
      new URL('../src/cli.mts', import.meta.url).pathname,
      'hithink-month',
      '--live',
      options.thscode,
      'A',
      'CNY'
    ],
    { env: {}, encoding: 'utf8' }
  );
  assert.equal(cli.status, 1);
  assert.equal(JSON.parse(cli.stdout).status, 'forbidden');
});
test('bounded backoff applies once to per-second limits only', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const request = read({
    ...options,
    retryRateLimit: true,
    fetchImpl: async () =>
      ++calls === 1
        ? Response.json({ code: 4001, message: 'rate_limited' }, { status: 429 })
        : ok([row])
  });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(999);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.equal((await request).status, 'available');
  assert.equal(calls, 2);
  for (const [status, body, expected] of [
    [429, { code: 4001, message: 'daily_limited' }, 'daily-limited'],
    [403, { code: 4001 }, 'forbidden'],
    [429, { code: 4001 }, 'rate-limited'],
    [429, { message: 'unknown' }, 'rate-limited'],
    [200, { code: 2003 }, 'forbidden']
  ]) {
    calls = 0;
    const r = await read({
      ...options,
      retryRateLimit: true,
      fetchImpl: async () => {
        calls++;
        return Response.json(body, { status });
      }
    });
    assert.equal(r.status, expected);
    assert.equal(calls, 1);
  }
});
test('abort during backoff stops further dispatch', async () => {
  const controller = new AbortController();
  let calls = 0;
  const request = read({
    ...options,
    signal: controller.signal,
    retryRateLimit: true,
    fetchImpl: async () => {
      calls++;
      return Response.json({ code: 4001, message: 'rate_limited' });
    }
  });
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  assert.equal((await request).status, 'cancelled');
  assert.equal(calls, 1);
});
test('bounded concurrency never shares results between users or falls back to cached values', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const fetchImpl = async (_, init) => {
    await gate;
    return ok([{ ...row, unit_nav: init.headers['X-api-key'] === 'other' ? 2 : 1 }]);
  };
  const first = read({ ...options, fetchImpl }),
    second = read({ ...options, fetchImpl, apiKey: 'other' });
  const third = await read({
    ...options,
    fetchImpl: async () => {
      throw Error('unexpected');
    }
  });
  release();
  assert.equal(third.status, 'busy');
  assert.equal((await first).latest.value, '1');
  assert.equal((await second).latest.value, '2');
  const down = await read({
    ...options,
    fetchImpl: async () => {
      throw Error(options.apiKey);
    }
  });
  assert.equal(down.status, 'unavailable');
  assert.equal(down.latest, null);
  assert.doesNotMatch(JSON.stringify(down), /synthetic-key/);
});
test('a distribution can separate unit, cumulative and adjusted NAV without changing close', () => {
  const { query, observations } = JSON.parse(
    readFileSync(new URL('../examples/fund-observations.v1.json', import.meta.url), 'utf8')
  );
  const metrics = [
    ['unit-nav', 'per-share-unadjusted', '1.00'],
    ['cumulative-nav', 'cumulative', '1.10'],
    ['adjusted-nav', 'adjusted', '1.12'],
    ['close', 'close-unadjusted', '1.02']
  ];
  const rows = metrics.map(([metric, basis, value]) => ({
    ...observations[0],
    metric,
    basis,
    value
  }));
  for (const [metric, , value] of metrics)
    assert.equal(selectFundObservation({ ...query, metric }, rows).observation.value, value);
});

test('snapshot checks compare dated unit NAVs for the same fund and valuation day only', async () => {
  const day = row.nav_date;
  const check = async (snapshot, expected) => {
    let calls = 0;
    const result = await read({ ...options, checkSnapshot: true,
      fetchImpl: async () => ++calls === 1 ? ok([row]) : ok([snapshot]) });
    assert.equal(result.snapshot, expected);
    assert.equal(result.latest.value, '1.25');
    assert.equal(result.latest.observedOn, '2026-12-17');
    assert.equal(result.latest.source.identityEvidence, 'request-only');
    assert.equal(result.observations.length, 1);
    assert.equal(calls, 2);
  };
  const sameFund = { thscode: options.thscode, unit_nav: row.unit_nav };
  for (const nav_date of [day - 86400000, day + 86400000, day + 28800000, day + 1, null, String(day)]) {
    for (const unit_nav of [1.25, 1.27])
      await check({ ...sameFund, nav_date, unit_nav, chg_pct_date: day }, 'unverified');
  }
  await check({ ...sameFund, chg_pct_date: day }, 'unverified');
  await check({ ...sameFund, nav_date: day, thscode: '999991.SYN' }, 'unverified');
  await check({ ...sameFund, nav_date: day, chg_pct_date: day - 86400000 }, 'consistent');
  await check({ ...sameFund, nav_date: day, unit_nav: 1.27 }, 'different');
});

test('single-day NAV distinguishes provider missing from a successful month without that observation', async () => {
  const providerCases = [[404, {}], [200, { code: 3001 }], [200, { code: 3002 }]];
  for (const [status, body] of providerCases) {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return Response.json(body, { status });
    };
    const result = await readHiThinkUnitNav({ ...options, on: '2026-12-17', fetchImpl });
    assert.equal(result.status, 'missing');
    assert.equal(result.reason, 'provider-state');
    assert.equal(result.observation, null);
    assert.equal(calls, 1);
    assert.deepEqual(await read({ ...options, fetchImpl }), {
      status: 'missing', thscode: options.thscode, observations: [], latest: null, snapshot: 'unchecked'
    });
  }
  for (const items of [[], [row]]) {
    const result = await readHiThinkUnitNav({ ...options, on: '2026-12-19', fetchImpl: async () => ok(items) });
    assert.equal(result.status, 'missing');
    assert.equal(result.reason, 'no-exact-observation');
    assert.equal(result.observation, null);
  }
  const available = await readHiThinkUnitNav({ ...options, on: '2026-12-17', fetchImpl: async () => ok([row]) });
  assert.equal(available.status, 'available');
  assert.equal(available.reason, null);
  assert.equal(available.observation.value, '1.25');
});
