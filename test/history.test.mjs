import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as data from '../src/index.mts';

const fixture = 'examples/fund-observations.v1.json';
const {
  query,
  observations: [row, close]
} = JSON.parse(readFileSync(fixture));
const fund = { market: 'CN-OTC', code: '999999', shareClass: 'A' };
const q = { ...query, fund, on: '2028-03-01', knownBy: '2028-03-01' };
const nav = { ...row, fund, observedOn: '2028-02-28', disclosedOn: '2028-02-28', value: '1.0000' };
const leap = { ...nav, observedOn: '2028-02-29', disclosedOn: '2028-03-01', value: '0' };
const code = (name) => (error) =>
  error instanceof data.FundDataError && error.code === name && error.message === name;

test('one exact result per calendar day, even across weekends, dividends and missing dates', () => {
  const rows = [
    leap,
    close,
    { ...leap, fund: { ...fund, shareClass: 'C' } },
    { ...leap, metric: 'cumulative-nav', basis: 'cumulative', value: '1.5432' },
    { ...leap, metric: 'adjusted-nav', basis: 'adjusted', value: '1.8888' },
    nav
  ];
  const history = data.selectFundHistory(q, rows, '2028-02-27');
  assert.equal(history.schemaVersion, 'fundlix-fund-history@1');
  assert.deepEqual(
    history.days.map((day) => day.observation?.value ?? null),
    [null, '1.0000', '0', null]
  );
  assert.equal(history.latestAvailable?.observedOn, leap.observedOn);
  assert.equal(history.days.at(-1).status, 'missing');
  for (const day of history.days)
    assert.deepEqual(day, data.selectFundObservation(day.query, rows));
  assert.equal(
    data.selectFundHistory({ ...q, metric: 'cumulative-nav' }, rows, '2028-02-29').latestAvailable
      .value,
    '1.5432'
  );
  assert.equal(
    data.selectFundHistory({ ...q, metric: 'adjusted-nav' }, rows, '2028-02-29').latestAvailable
      .value,
    '1.8888'
  );
});

test('an earlier cutoff, unknown publication and stale providers never reveal a future value', () => {
  for (const disclosedOn of [leap.disclosedOn, null]) {
    const h = data.selectFundHistory(
      { ...q, on: leap.observedOn, knownBy: leap.observedOn },
      [{ ...leap, disclosedOn, value: '6.5555' }],
      '2028-02-29'
    );
    assert.equal(h.days[0].status, 'not-yet-disclosed');
    assert.equal(h.latestAvailable, null);
    assert.doesNotMatch(JSON.stringify(h), /6\.5555/);
  }
  for (const status of ['stale', 'forbidden', 'missing']) {
    const h = data.selectFundHistory(q, [nav, { ...leap, status, value: null }], '2028-02-28');
    assert.equal(h.days[1].status, status);
    assert.equal(h.latestAvailable.value, nav.value);
  }
});

test('history rejects duplicates, mixed sources, currency switches and invalid ranges', () => {
  const history = (rows, from = '2028-02-28') => data.selectFundHistory(q, rows, from);
  assert.throws(() => history([nav, nav]), code('FUND_DATA_AMBIGUOUS_OBSERVATION'));
  for (const change of [
    { currency: 'USD' },
    { source: { ...nav.source, provider: 'other' } },
    { source: { ...nav.source, identityEvidence: 'verified-response' } }
  ])
    assert.throws(
      () => history([nav, { ...leap, ...change }]),
      code('FUND_DATA_INCONSISTENT_SERIES')
    );
  assert.equal(history([], '2027-03-02').days.length, 366);
  for (const day of ['2027-03-01', '2028-03-02', '2027-02-29', null])
    assert.throws(() => history([], day), code('FUND_DATA_INVALID_RANGE'));
  assert.throws(
    () => data.selectFundHistory({ ...q, metric: 'holding-weight' }, [], '2028-02-28'),
    code('FUND_DATA_UNSUPPORTED_HISTORY')
  );
  for (const rows of [new Array(2), Array(257).fill(nav), [null]])
    assert.throws(() => history(rows), code('FUND_DATA_INVALID_CONTRACT'));
});

test('core errors carry stable machine codes and keep private cause text out of results', async () => {
  assert.throws(() => data.fundQuery({}), code('FUND_DATA_INVALID_CONTRACT'));
  assert.throws(
    () => data.compareFundObservations(q, [], [], '-1'),
    code('FUND_DATA_INVALID_TOLERANCE')
  );
  await assert.rejects(
    data.readFund(q, () => {
      throw Error('secret');
    }),
    code('FUND_DATA_SOURCE_FAILED')
  );
  await assert.rejects(
    data.readFund(q, [], { signal: AbortSignal.abort('secret') }),
    code('FUND_DATA_CANCELLED')
  );
});

test('offline history CLI supports a local source and rejects incompatible options', () => {
  const run = (...args) =>
    spawnSync(process.execPath, ['src/cli.mts', '--input', fixture, ...args], {
      env: {},
      encoding: 'utf8',
      input: '[]'
    });
  const history = run('--from', '2028-02-28');
  assert.equal(history.status, 0, history.stderr);
  assert.equal(JSON.parse(history.stdout).latestAvailable.value, row.value);
  assert.equal(
    JSON.parse(run('--source', '-', '--from', '2028-02-28').stdout).latestAvailable,
    null
  );
  assert.match(run('--compare', '-', '--from', '2028-02-28').stderr, /FUND_DATA_USAGE/);
  assert.match(run('--from', '2028-02-30').stderr, /FUND_DATA_INVALID_RANGE/);
});
