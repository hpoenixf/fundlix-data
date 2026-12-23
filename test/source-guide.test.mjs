import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { routes, findRoute } from '../src/source-guide.mts';

test('both language guides agree with the same catalog for each advertised example', () => {
  for (const [i, name] of ['CONNECT.md', 'CONNECT.zh-CN.md'].entries()) {
    const guide = readFileSync(name, 'utf8');
    for (const route of routes) {
      const question = route.questions[i];
      assert.ok(
        guide.includes(
          '| ' +
            question +
            ' | ' +
            route.entry +
            ' | ' +
            route.official +
            ' | ' +
            (route.variables.join(', ') || '—') +
            ' |'
        )
      );
      assert.deepEqual(findRoute(question).route, route);
      assert.equal(findRoute(route.id).route.id, route.id);
    }
  }
});
test('both connection guides use the project-local binary for route discovery', () => {
  for (const [name, question] of [
    ['CONNECT.md', 'Wind unadjusted close'],
    ['CONNECT.zh-CN.md', '同花顺场外基金单位净值']
  ]) {
    const guide = readFileSync(name, 'utf8');
    assert.ok(!/`fundlix-data route(?:[ `])/u.test(guide), name + ' uses a bare executable');
    for (const args of ['', ' "' + question + '"', ' sofr', ' cpi-u', ' check-eur-usd']) {
      assert.ok(guide.includes('`./node_modules/.bin/fundlix-data route' + args + '`'), name);
    }
    assert.match(guide, /1\.4\.1[^\n]*`unsupported`/u, name);
    assert.ok(guide.includes('`--help`'), name);
    assert.ok(guide.includes('`next`') && guide.includes('`./node_modules/.bin/fundlix-data`'), name);
  }
});
test('mixed and unknown requests do not guess an entitlement or echo input', () => {
  assert.equal(findRoute('  wind  未复权收盘价 ').route.entry, 'fundlix-host');
  for (const q of ['Wind NAV', 'SOFR & Wind', 'yesterday', '', 'private-input']) {
    assert.equal(findRoute(q).status, 'unsupported');
    assert.equal(findRoute(q).route, null);
  }
});
test('offline CLI rejects provider and secret access', () => {
  const guard = `globalThis.fetch=()=>{throw Error("network")};
  process.env=new Proxy(process.env,{get(t,k){if(String(k).endsWith("_API_KEY") || String(k).startsWith("APCA_") || k === "FUNDLIX_SEC_USER_AGENT")throw Error("secret/contact read");return Reflect.get(t,k)}});`;
  for (const row of routes) {
    const res = spawnSync(
      process.execPath,
      [
        '--import',
        'data:text/javascript,' + encodeURIComponent(guard),
        'src/cli.mts',
        'route',
        row.questions[1]
      ],
      { encoding: 'utf8', env: {} }
    );
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout), findRoute(row.id));
  }
  const wind = findRoute('wind-close');
  assert.equal(wind.closeIsUnitNav, false);
  assert.match(wind.route.next, /^https:\/\/github.com\/hpoenixf\/fundlix\//);
  assert.equal(findRoute('sofr').route.accountRequired, false);
  assert.equal(findRoute('hithink-nav').route.accountRequired, true);
});

test('two public route IDs guide the next explicit read without promising a value', () => {
  const examples = [
    ['cpi-u', ['api.bls.gov'], 'unavailable', 'index (1982-84=100)'],
    ['check-eur-usd', ['data-api.ecb.europa.eu', 'api.statistiken.bundesbank.de'], 'incomplete', 'USD per 1 EUR']
  ];
  // Return service failures locally: even a supported keyless route is not evidence of a data read.
  const mock = `globalThis.fetch=async(url,init)=>{
    if (init.credentials !== 'omit') throw Error('unexpected credential mode');
    console.error(new URL(url).hostname);
    return new Response(null,{status:503});
  };`;
  for (const [id, hosts, unavailable, unit] of examples) {
    const lookup = findRoute(id);
    assert.equal(lookup.status, 'supported');
    assert.equal(lookup.offline, true);
    assert.equal(lookup.route.accountRequired, false);
    assert.equal(lookup.route.permission, 'public');
    assert.deepEqual(lookup.route.variables, []);
    const [bin, ...args] = lookup.route.next.split(' ');
    assert.equal(bin, 'fundlix-data');
    assert.equal(args[0], id);
    const res = spawnSync(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(mock), 'src/cli.mts', ...args
    ], { encoding: 'utf8', env: {} });
    assert.equal(res.status, 1);
    assert.deepEqual(res.stderr.trim().split(/\r?\n/).sort(), [...hosts].sort());
    const result = JSON.parse(res.stdout);
    assert.equal(result.status, unavailable);
    assert.equal(result.unit, unit);
  }
  for (const q of ['US inflation rate', 'ECB EUR per USD reference rate', 'cpi-u check-eur-usd']) {
    assert.equal(findRoute(q).status, 'unsupported');
  }
});

test('Treasury vintage and SEC annual revenue have explicit, distinct offline routes', () => {
  const fred = findRoute('fred-dgs10');
  assert.equal(fred.status, 'supported');
  assert.equal(fred.route.accountRequired, true);
  assert.deepEqual(fred.route.variables, ['FRED_API_KEY']);
  assert.match(fred.route.next, /--vintage/);
  const sec = findRoute('sec-edgar');
  assert.equal(sec.status, 'supported');
  assert.equal(sec.route.accountRequired, false);
  assert.equal(sec.route.permission, 'public-contact-required');
  assert.deepEqual(sec.route.variables, ['FUNDLIX_SEC_USER_AGENT']);
  for (const [lookup, status] of [[fred, 'forbidden'], [sec, 'SEC_USER_AGENT_REQUIRED']]) {
    const guard = 'globalThis.fetch=()=>{throw Error("unexpected network dispatch")};';
    const [bin, ...args] = lookup.route.next.split(' ');
    assert.equal(bin, 'fundlix-data');
    const result = spawnSync(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(guard), 'src/cli.mts', ...args
    ], { encoding: 'utf8', env: {} });
    assert.equal(result.status, 1);
    if (lookup === fred) assert.equal(JSON.parse(result.stdout).status, status);
    else {
      assert.equal(result.stdout, '');
      assert.equal(result.stderr.trim(), status);
    }
  }
  assert.equal(findRoute('FRED and SEC').status, 'unsupported');
});

test('Alpaca discovery describes the single-venue history reader without granting access', () => {
  const lookup = findRoute('alpaca-iex-close');
  assert.equal(lookup.status, 'supported');
  assert.equal(lookup.offline, true);
  const route = lookup.route;
  assert.equal(route.entry, 'standalone');
  assert.equal(route.metric, 'us-historical-iex-unadjusted-close-usd');
  assert.equal(route.accountRequired, true);
  assert.deepEqual(route.variables, ['APCA_API_KEY_ID', 'APCA_API_SECRET_KEY']);
  assert.equal(route.permission, 'alpaca-iex-market-data');
  for (const question of ['US consolidated close', '美股全市场实时收盘价', 'Alpaca adjusted close'])
    assert.equal(findRoute(question).status, 'unsupported');

  const [bin, ...args] = route.next.split(' ');
  assert.equal(bin, 'fundlix-data');
  const guard = 'globalThis.fetch=()=>{console.error("unexpected dispatch");throw Error("no network")};';
  const result = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(guard), 'src/cli.mts', ...args
  ], { env: {}, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  const quote = JSON.parse(result.stdout);
  assert.equal(quote.provider, 'alpaca');
  assert.equal(quote.feed, 'iex');
  assert.equal(quote.basis, 'close-unadjusted');
  assert.equal(quote.status, 'forbidden');
  assert.equal(quote.value, null);
});

test('whole-market turnover and breadth stay unsupported; manual pages are not data or providers', () => {
  const guard = `globalThis.fetch=()=>{throw Error('unexpected network')};
    process.env=new Proxy(process.env,{get(t,k){if(/KEY|SECRET|TOKEN/.test(String(k)))throw Error('unexpected credential access');return Reflect.get(t,k)}});`;
  for (const [q, metric] of [['今天A股全市场成交额', 'turnover'], ['A-share market breadth', 'advancers-and-decliners']]) {
    const cli = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(guard),
      'src/cli.mts', 'route', q], { env: {}, encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.equal(cli.stderr, '');
    const result = JSON.parse(cli.stdout);
    assert.equal(result.schema, 'fundlix-data-route@1');
    assert.equal(result.status, 'unsupported');
    assert.equal(result.route, null);
    assert.equal(result.guidance.metric, metric);
    assert.match(result.guidance.note, q.startsWith('A-share') ? /index move/ : /涨跌家数/);
    assert.equal(result.guidance.observation, null);
    assert.equal(result.guidance.reason, 'no-verified-cross-venue-source');
    assert.deepEqual(result.guidance.venuePages.map(({ venue, url }) => [venue, new URL(url).hostname]),
      [['SSE', 'www.sse.com.cn'], ['SZSE', 'www.szse.cn'], ['BSE', 'www.bse.cn']]);
  }
  assert.equal(findRoute('今天A股全市场涨跌家数？').guidance.metric, 'advancers-and-decliners');
  assert.equal(findRoute('  A-share   market turnover  ').guidance.metric, 'turnover');
  for (const q of ['沪深两市成交额', 'CSI 300 turnover', 'A-share market breadth & SOFR', 'private-input'])
    assert.equal('guidance' in findRoute(q), false);
  assert.equal(findRoute('wind-csi300-snapshot').status, 'supported');
  assert.equal('guidance' in findRoute(), false);
});
