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
