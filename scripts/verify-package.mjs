import { createHash } from 'node:crypto';
import { installPublished, retain, waitForPublished } from './npm-release.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, delimiter } from 'node:path';
import { verifyHost } from './host-compatibility.mjs';
import assert from 'node:assert/strict';

process.env.PATH = dirname(process.execPath) + delimiter + process.env.PATH;
console.log('Consumer runtime', process.version);
const args = process.argv.slice(2);
const registry = args[0] === '--registry';
if (registry) args.shift();
if (args.length && (args.length !== 2 || args[0] !== '--host'))
  throw Error('Expected [--registry] [--host PATH]');
const root = mkdtempSync(join(tmpdir(), 'fundlix-consumer-'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
try {
  const [packed] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', root], {
      encoding: 'utf8'
    })
  );
  assert.equal(packed.name, '@fundlix/data');
  assert.equal(packed.version, pkg.version);
  for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies'])
    assert.deepEqual(Object.keys(pkg[key] ?? {}), [], key);
  const files = [
    'package.json',
    'LICENSE',
    'README.md',
    'README.zh-CN.md',
    'CONNECT.md',
    'CONNECT.zh-CN.md',
    'PROVIDERS.md',
    'API.md',
    'MCP.md',
    'CHANGELOG.md',
    'examples/research-inputs.mjs',
    'examples/research.mjs',
    'examples/fund-observations.v1.json'
  ];
  for (const module of readdirSync('src').filter((s) => s.endsWith('.mts'))) {
    for (const suffix of ['.mjs', '.d.mts']) files.push('dist/' + module.slice(0, -4) + suffix);
  }
  assert.deepEqual(packed.files.map((f) => f.path).sort(), files.sort());
  writeFileSync(join(root, 'package.json'), '{"private":true,"type":"module"}');
  const install = ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--save-exact'];
  if (registry) {
    assert.equal(pkg.private, false, 'candidate still private; public verification disabled');
    const expected = process.env.EXPECTED_SHA256;
    if (expected !== undefined) {
      const bytes = readFileSync(join(root, packed.filename));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
    }
    await waitForPublished(pkg.version, packed.integrity);
    install.push(
      '--registry=https://registry.npmjs.org/',
      '--prefer-online',
      '--json',
      '--cache=' + join(root, 'registry-cache'),
      pkg.name + '@' + pkg.version
    );
  } else install.push('--offline', './' + packed.filename);
  // Never pass a developer login or a staging credential to the public consumer.
  const env = registry
    ? { PATH: process.env.PATH, HOME: root, npm_config_userconfig: join(root, '.npmrc') }
    : process.env;
  const installOnce = () => execFileSync('npm', install, { cwd: root, env });
  if (registry) await installPublished(pkg.version, installOnce);
  else installOnce();
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  assert.deepEqual(Object.keys(lock.packages).sort(), ['', 'node_modules/' + pkg.name]);
  const installed = lock.packages['node_modules/' + pkg.name];
  assert.equal(installed.version, pkg.version);
  assert.equal(installed.integrity, packed.integrity);
  if (registry) assert.equal(new URL(installed.resolved).origin, 'https://registry.npmjs.org');
  const path = join(root, 'node_modules', pkg.name);
  for (const f of files) assert.deepEqual(readFileSync(join(path, f)), readFileSync(f), f);
  const invoke = (...args) =>
    spawnSync(join(root, 'node_modules/.bin/fundlix-data'), args, {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: process.env.PATH }
    });
  const routeCatalog = JSON.parse(invoke('route').stdout);
  assert.equal(routeCatalog.status, 'catalog');
  assert.equal(routeCatalog.sampleIsMarketData, false);
  assert.equal(routeCatalog.closeIsUnitNav, false);
  const guard = join(root, 'offline.mjs');
  writeFileSync(guard, `import { Socket } from 'node:net';
    Socket.prototype.connect = globalThis.fetch = () => { throw Error('Offline only'); };
    process.env = new Proxy(process.env, {get(t,k) {
      if (String(k).endsWith('_API_KEY')) throw Error('No key reads');
      return Reflect.get(t,k);
    }});`);
  for (const route of routeCatalog.routes) {
    const result = spawnSync(process.execPath, ['--import', guard, join(path, 'dist/cli.mjs'), 'route', route.questions[1]], {
      cwd: root, env: {}, encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).route, route);
  }
  assert.equal(JSON.parse(invoke('route', 'unknown').stdout).status,'unsupported');
  const research = JSON.parse(
    execFileSync(process.execPath, [join(path, 'examples/research.mjs')], {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: process.env.PATH }
    })
  );
  assert.equal(research.synthetic, true);
  assert.deepEqual(
    research.shares.map((row) => row.profile.annualPercent.salesService),
    [0, 0.3]
  );
  assert.equal(research.series[0].records.at(-1).row.value, 102);
  assert.equal(research.closingDay.status, 'missing');
  assert.equal(research.fx.days[1].row.baseUnits, 100);
  assert.equal(research.pe.coveredMonths, 2);
  assert.equal(research.index.row.holdings[0].weight, 4);
  assert.equal(research.wind.observations[1].value, null);
  assert.equal(research.calendar[1][0].status, 'early-close');
  assert.equal(research.disclosures[0][0].records[0].rule, null);
  assert.deepEqual(
    research.cpi.map((row) => row.yearOnYear.row.value),
    [0.6, 0.5]
  );
  assert.equal(research.spending[0].row.householdSize, null);
  assert.equal(research.wage.row.includesFreelance, false);
  const demo = invoke();
  assert.equal(demo.status, 0, demo.stderr);
  assert.equal(JSON.parse(demo.stdout).observation.source.identityEvidence, 'synthetic');
  const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
  const nav = (id, on) =>
    request(id, 'tools/call', {
      name: 'query_data',
      arguments: {
        dataset: 'fund-observations.sample',
        query: {
          fund: { market: 'SSE', code: '510300', shareClass: null },
          metric: 'unit-nav',
          on,
          knownBy: null
        }
      }
    });
  const mcp = spawnSync(process.execPath, ['--import', guard, join(path, 'dist/mcp-cli.mjs')], {
    cwd: root,
    encoding: 'utf8',
    env: {},
    timeout: 10_000,
    input:
      [
        request(1, 'initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'package-smoke-test', version: '1' }
        }),
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        request(2, 'tools/list', {}),
        request(3, 'tools/call', { name: 'list_data', arguments: {} }),
        nav(4, '2028-02-29'),
        nav(5, '2028-03-02'),
        nav(6, '2028-02-30')
      ].map(JSON.stringify).join('\n') + '\n'
  });
  assert.equal(mcp.status, 0, mcp.error?.message ?? mcp.stderr);
  assert.equal(mcp.stderr, '');
  const messages = mcp.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(messages.map((message) => message.id), [1, 2, 3, 4, 5, 6]);
  const [, tools, datasets, available, missing, invalidMcp] = messages.map(({ result }) => result);
  assert.deepEqual(tools.tools.map(({ name }) => name), ['list_data', 'describe_data', 'query_data']);
  assert.deepEqual(datasets.structuredContent.items.map(({ id }) => id), [
    'fund-observations.sample',
    'fund-observations.local'
  ]);
  const { observation, status } = available.structuredContent;
  assert.equal(status, 'available');
  assert.equal(observation.value, '1.2345');
  assert.equal(observation.observedOn, '2028-02-29');
  assert.equal(observation.metric, 'unit-nav');
  assert.equal(observation.unit, 'currency-per-share');
  assert.equal(observation.currency, 'CNY');
  assert.equal(observation.source.identityEvidence, 'synthetic');
  assert.equal(missing.structuredContent.status, 'missing');
  assert.equal(missing.structuredContent.observation, null);
  assert.equal(invalidMcp.isError, true);
  assert.equal(invalidMcp.structuredContent.error, 'FUND_DATA_INVALID_CONTRACT');
  const fixture = JSON.parse(invoke('--example').stdout);
  const fixtureFile = join(root, 'input.json');
  const sourceFile = join(root, 'rows.json');
  writeFileSync(fixtureFile, JSON.stringify(fixture));
  const row = fixture.observations[0];
  row.source.provider = 'local';
  row.source.reference = 'synthetic:comparison';
  row.value = '1.2346';
  writeFileSync(sourceFile, JSON.stringify([row]));
  const replacement = invoke('--input', fixtureFile, '--source', sourceFile);
  assert.equal(replacement.status, 0, replacement.stderr);
  assert.equal(JSON.parse(replacement.stdout).observation.value, '1.2346');
  const compare = invoke('--input', fixtureFile, '--compare', sourceFile);
  assert.equal(compare.status, 1);
  assert.equal(JSON.parse(compare.stdout).difference, '0.0001');
  const invalid = invoke('boc-usd-cad', '--on', '2026-02-30');
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /FUND_DATA_INVALID_DATE/);
  const denied = invoke('hithink-nav', '--live', '999999.SYN', 'A', '2026-01-01', 'CNY');
  assert.equal(denied.status, 1);
  assert.equal(JSON.parse(denied.stdout).status, 'forbidden');
  for (const [command, status] of [
    [['fred-dgs10', '--live', '2025-01-02', '--vintage', '2025-01-06'], 'forbidden'],
    [['us-close', '--live', 'alpaca', 'IVV', '2025-06-12'], 'forbidden'],
    [['hithink-month', '--live', '999999.SYN', 'A', 'CNY', '--check-snapshot'], 'forbidden'],
    [['us-close', '--live', 'twelvedata', 'IBM', '2025-01-02'], 'forbidden'],
    [['compare-us-closes', '--live', 'SPY', '2025-01-02', '--tolerance', '0.01'], 'incomplete']
  ]) {
    const r = invoke(...command);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).status, status);
  }
  for (const cmd of [
    ['sofr', '--on', '2025-02-29'],
    ['cpi-u', '--month', '2025-13']
  ]) {
    const r = invoke(...cmd);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /FUND_DATA_INVALID_DATE/);
  }
  const history = invoke('--input', fixtureFile, '--source', sourceFile, '--from', '2028-02-28');
  assert.equal(history.status, 0, history.stderr);
  const { days, latestAvailable } = JSON.parse(history.stdout);
  assert.deepEqual(
    days.map((day) => day.status),
    ['missing', 'available']
  );
  assert.equal(latestAvailable.value, '1.2346');
  writeFileSync(join(root, 'consumer.mts'), readFileSync('scripts/consumer.mts'));
  execFileSync(
    process.execPath,
    [
      resolve('node_modules/typescript/bin/tsc'),
      '--strict',
      '--module',
      'NodeNext',
      '--target',
      'ES2022',
      'consumer.mts'
    ],
    { cwd: root, stdio: 'inherit' }
  );
  execFileSync(process.execPath, ['consumer.mjs'], { cwd: root });
  if (args.length) verifyHost(root, resolve(args[1]));
  console.log(
    pkg.name,
    pkg.version,
    packed.integrity,
    registry ? 'registry consumer passed' : 'offline consumer passed'
  );
  if (!registry) retain(packed, root);
} finally {
  rmSync(root, { recursive: true, force: true });
}
