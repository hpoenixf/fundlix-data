import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readAlpacaClose } from '../src/index.mts';

const credentials = { keyId: 'test-id', secret: 'test-secret' };
const day = '2025-06-12';
test('Alpaca requests only the historical raw IEX daily bar across DST', async () => {
  for (const [date, hour] of [
    [day, '04'],
    ['2025-01-07', '05']
  ]) {
    const t = date + 'T' + hour + ':00:00Z';
    let request;
    const result = await readAlpacaClose('IVV', date, {
      ...credentials,
      fetchImpl: async (url, init) => {
        request = [new URL(url), init];
        return Response.json({ symbol: 'IVV', bars: [{ t, c: 10.25 }], next_page_token: null });
      }
    });
    const [url, init] = request;
    assert.equal(url.origin + url.pathname, 'https://data.alpaca.markets/v2/stocks/IVV/bars');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      start: date + 'T04:00:00Z',
      end: date + 'T05:00:00Z',
      asof: date,
      timeframe: '1Day',
      adjustment: 'raw',
      feed: 'iex',
      currency: 'USD',
      limit: '1'
    });
    assert.equal(init.headers['APCA-API-SECRET-KEY'], credentials.secret);
    assert.equal(init.headers['APCA-API-KEY-ID'], credentials.keyId);
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'GET');
    assert.equal(result.value, '10.25');
    assert.equal(result.timestamp, t);
    assert.equal(result.feed, 'iex');
    assert.equal(result.currency, 'USD');
    assert.equal(result.timezone, 'America/New_York');
    assert.equal(result.basis, 'close-unadjusted');
    assert.doesNotMatch(url.href + JSON.stringify(result), /test-secret|test-id/);
  }
});
test('no fallback, adjacent prices, partial sessions or leaked diagnostics', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    throw Error('test-secret');
  };
  assert.equal((await readAlpacaClose('IVV', day, { fetchImpl })).status, 'forbidden');
  assert.equal(
    (await readAlpacaClose('IVV', '2099-01-01', { ...credentials, fetchImpl })).reason,
    'historical-only'
  );
  assert.equal((await readAlpacaClose('IVV', '2099-01-01', { ...credentials, fetchImpl })).retrievedAt, null);
  await assert.rejects(readAlpacaClose('../orders', day, { ...credentials, fetchImpl }));
  assert.equal(calls, 0);
  for (const [response, status] of [
    [403, 'forbidden'],
    [429, 'rate-limited'],
    [{ bars: [], symbol: 'IVV' }, 'missing'],
    [{ symbol: 'SPY', bars: [] }, 'invalid-response'],
    [{ symbol: 'IVV', bars: [{ t: '2025-06-11T04:00:00Z', c: 1 }] }, 'invalid-response'],
    [{ symbol: 'IVV', bars: [{ t: day + 'T05:00:00Z', c: 1 }] }, 'invalid-response']
  ]) {
    const result = await readAlpacaClose('IVV', day, {
      ...credentials,
      fetchImpl: async () =>
        typeof response === 'number'
          ? new Response('test-secret', { status: response })
          : Response.json(response)
    });
    assert.equal(result.status, status);
    assert.equal(result.value, null);
    assert.equal(result.timestamp, null);
    assert.doesNotMatch(JSON.stringify(result), /test-secret/);
  }
  const cli = spawnSync(
    process.execPath,
    ['src/cli.mts', 'us-close', '--live', 'alpaca', 'IVV', day],
    { encoding: 'utf8', env: {} }
  );
  assert.equal(cli.status, 1);
  assert.equal(JSON.parse(cli.stdout).status, 'forbidden');
  assert.equal(JSON.parse(cli.stdout).reason, 'credentials-required');
  const blocked = JSON.parse(cli.stdout);
  assert.match(blocked.nextStep, /APCA_API_KEY_ID.*APCA_API_SECRET_KEY/);
  assert.equal(blocked.offlineExample.command, 'fundlix-data --example');
  assert.match(blocked.offlineExample.description, /synthetic.*not.*Alpaca/i);
  assert.equal(cli.stderr, '');
  const example = spawnSync(process.execPath, ['src/cli.mts', '--example'], { encoding: 'utf8', env: {} });
  assert.equal(example.status, 0, example.stderr);
  assert.ok(JSON.parse(example.stdout).observations.every(row => row.source.identityEvidence === 'synthetic'));
});

test('each half of the read-only credential pair is rejected before reaching the provider', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    throw Error('unexpected live fetch');
  };
  for (const partial of [{ keyId: credentials.keyId }, { secret: credentials.secret }]) {
    const result = await readAlpacaClose('IVV', day, { ...partial, fetchImpl });
    assert.equal(result.status, 'forbidden');
    assert.equal(result.reason, 'credentials-required');
    assert.equal(result.retrievedAt, null);
    assert.equal(result.value, null);
    assert.equal(result.timestamp, null);
    assert.doesNotMatch(JSON.stringify(result), /test-id|test-secret/);
  }
  assert.equal(calls, 0);
});

test('an impossible date never prompts for a key, including between UTC and New York midnight', async (t) => {
  // The UTC calendar is June 13, but June 12 is not yet a completed New York day.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2025-06-13T02:00:00Z') });
  let calls = 0;
  const fetchImpl = async () => { calls++; throw Error('unexpected request'); };
  for (const pair of [{}, { keyId: 'test-id' }, { secret: 'test-secret' }, credentials]) {
    for (const on of ['2025-06-12', '2025-06-13']) {
      const result = await readAlpacaClose('IVV', on, { ...pair, fetchImpl });
      assert.equal(result.reason, 'historical-only');
      assert.equal(result.status, 'missing');
      assert.equal(result.value, null);
      assert.equal(result.retrievedAt, null);
    }
  }
  const historical = await readAlpacaClose('IVV', '2025-06-11', { fetchImpl });
  assert.equal(historical.reason, 'credentials-required');
  assert.equal(calls, 0);
  const cli = spawnSync(process.execPath,
    ['src/cli.mts', 'us-close', '--live', 'alpaca', 'IVV', '2099-01-01'],
    { encoding: 'utf8', env: {} });
  assert.equal(cli.status, 1);
  assert.equal(cli.stderr, '');
  const report = JSON.parse(cli.stdout);
  assert.equal(report.reason, 'historical-only');
  assert.match(report.nextStep, /completed New York calendar day/);
  assert.doesNotMatch(report.nextStep, /KEY|credential/i);
});

test('ambiguous or paginated bars fail closed rather than returning the first close', async () => {
  const row = { t: day + 'T04:00:00Z', c: 10.25 };
  for (const response of [
    { symbol: 'IVV', bars: [row], next_page_token: 'synthetic-page' },
    { symbol: 'IVV', bars: [row, { ...row, c: 10.5 }], next_page_token: null },
    { symbol: 'IVV', bars: [], next_page_token: 'synthetic-page' }
  ]) {
    let calls = 0;
    const result = await readAlpacaClose('IVV', day, {
      ...credentials,
      fetchImpl: async () => {
        calls++;
        return Response.json(response);
      }
    });
    assert.equal(calls, 1, 'the reader does not follow pages or retry ambiguous data');
    assert.equal(result.status, 'invalid-response');
    assert.equal(result.value, null);
    assert.equal(result.timestamp, null);
    assert.doesNotMatch(JSON.stringify(result), /synthetic-page/);
  }
});

test('Alpaca CLI distinguishes a provider decision from missing credentials without a fallback request', () => {
  for (const [code, status, reason, hint] of [
    [401, 'forbidden', 'provider-forbidden', /IEX.*permission/i],
    [403, 'forbidden', 'provider-forbidden', /IEX.*permission/i],
    [429, 'rate-limited', undefined, /quota/i],
    [200, 'available', undefined, null]
  ]) {
    const body = code === 200
      ? JSON.stringify({ symbol: 'IVV', bars: [{ t: day + 'T04:00:00Z', c: 10.25 }] })
      : 'vendor-secret-fixture';
    const stub = `let calls = 0; process.once('exit', () => { if (calls !== 1) process.exitCode = 99; });
      globalThis.fetch = async () => { calls++; return new Response(${JSON.stringify(body)}, { status: ${code} }); };`;
    const cli = spawnSync(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(stub),
      'src/cli.mts', 'us-close', '--live', 'alpaca', 'IVV', day
    ], { encoding: 'utf8', env: {
      APCA_API_KEY_ID: credentials.keyId,
      APCA_API_SECRET_KEY: credentials.secret
    } });
    assert.equal(cli.status, hint ? 1 : 0, cli.stderr);
    const result = JSON.parse(cli.stdout);
    assert.equal(result.status, status);
    assert.equal(result.reason, reason);
    if (hint) {
      assert.equal(result.value, null);
      assert.match(result.nextStep, hint);
      assert.equal(result.offlineExample.command, 'fundlix-data --example');
    } else {
      assert.equal(result.value, '10.25');
      assert.equal(result.nextStep, undefined);
      assert.equal(result.offlineExample, undefined);
    }
    assert.equal(cli.stderr, '');
    assert.doesNotMatch(cli.stdout + cli.stderr, /test-id|test-secret|vendor-secret-fixture/);
  }
});
