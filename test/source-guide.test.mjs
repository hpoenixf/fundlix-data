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
  process.env=new Proxy(process.env,{get(t,k){if(String(k).endsWith("_API_KEY"))throw Error("secret read");return Reflect.get(t,k)}});`;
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
