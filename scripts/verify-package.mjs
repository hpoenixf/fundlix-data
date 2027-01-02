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
    'assets/data-provenance.en.svg',
    'assets/data-provenance.zh-CN.svg',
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
  const columnExample = spawnSync(process.execPath, ['--import', guard, join(path, 'examples/research.mjs'), '--columns'], {
    cwd: root, env: {}, encoding: 'utf8'
  });
  assert.equal(columnExample.status, 0, columnExample.stderr);
  const columns = JSON.parse(columnExample.stdout);
  assert.equal(columns.synthetic, true);
  assert.equal(columns.sameBasis.status, 'comparable');
  assert.deepEqual(columns.differentShare.reasons, ['different-fund-share']);
  assert.ok(columns.navAndPrice.reasons.includes('different-metric'));
  assert.deepEqual(columns.unreportedNavMetrics.map((row) => row.status), ['missing', 'missing']);
  assert.equal(columns.unknownAdjustment.status, 'unverified');
  assert.equal(columns.laterRevision.right.value, null);
  assert.equal(columns.laterRevision.right.revision, 'v2');
  assert.equal(columns.cashAndIncomeIncluded.cashTreatment, 'do-not-add-income-already-included');
  assert.equal(columns.benchmark.right.unit, 'points');
  const intervalExample = spawnSync(process.execPath, ['--import', guard, join(path, 'examples/research.mjs'), '--interval'], {
    cwd: root, env: {}, encoding: 'utf8'
  });
  assert.equal(intervalExample.status, 0, intervalExample.stderr);
  const interval = JSON.parse(intervalExample.stdout);
  assert.equal(interval.synthetic, true);
  assert.equal(interval.endpoints.status, 'comparable');
  assert.equal(interval.endpoints.start.column.value, 100);
  assert.equal(interval.endpoints.end.column.revision, 'v1');
  assert.equal(interval.missingEnd.status, 'incomplete');
  assert.equal(interval.missingEnd.end.column, null);
  const feeExample = spawnSync(process.execPath, ['--import', guard, join(path, 'examples/research.mjs'), '--fees'], {
    cwd: root, env: {}, encoding: 'utf8'
  });
  assert.equal(feeExample.status, 0, feeExample.stderr);
  const fees = JSON.parse(feeExample.stdout);
  assert.equal(fees.synthetic, true);
  assert.equal(fees.beforeEffective.status, 'missing');
  assert.deepEqual(fees.original.row.rate, { unit: 'percent-per-year', value: '0.4000' });
  assert.equal(fees.corrected.row.revision, 'v2');
  assert.equal(fees.corrected.row.rate.value, '0.4500');
  assert.equal(fees.otherShare.status, 'missing');
  const holdingsExample = spawnSync(process.execPath, ['--import', guard, join(path, 'examples/research.mjs'), '--holdings-report'], {
    cwd: root, env: {}, encoding: 'utf8'
  });
  assert.equal(holdingsExample.status, 0, holdingsExample.stderr);
  const holdings = JSON.parse(holdingsExample.stdout);
  assert.equal(holdings.synthetic, true);
  assert.equal(holdings.original.row.coverage, 'reported-subset');
  assert.equal(holdings.original.row.denominator, null);
  assert.deepEqual(holdings.original.row.holdings.map(r => r.weight), ['4.0000', null]);
  assert.deepEqual(holdings.corrected.row.holdings.map(r => r.weight), ['5.0000']);
  assert.equal(holdings.corrected.row.revision, 'v2');
  assert.equal(holdings.otherShare.status, 'missing');
  const basisInput = spawnSync(process.execPath, ['--import', guard, join(path, 'examples/research.mjs'), '--basis-input'], {
    cwd: root, env: {}, encoding: 'utf8'
  });
  assert.equal(basisInput.status, 0, basisInput.stderr);
  const basis = spawnSync(process.execPath, ['--import', guard, join(path, 'dist/cli.mjs'), '--input', '-', '--basis'], {
    cwd: root, env: {}, encoding: 'utf8', input: basisInput.stdout
  });
  assert.equal(basis.status, 0, basis.stderr);
  const basisResult = JSON.parse(basis.stdout);
  assert.equal(basisResult.status, 'comparable');
  assert.equal(basisResult.left.value, '1.2345');
  assert.equal(basisResult.right.value, '1.2346');
  const { schemaVersion: _, ...basisQuery } = JSON.parse(basisInput.stdout);
  const demo = invoke();
  assert.equal(demo.status, 0, demo.stderr);
  assert.equal(JSON.parse(demo.stdout).observation.source.identityEvidence, 'synthetic');
  const sampleNav = (on) => ({
    fund: { market: 'SSE', code: '510300', shareClass: null },
    metric: 'unit-nav', on, knownBy: null
  });
  // The documented absolute launch tuple must work outside the npm consumer project.
  // Keep the .bin test below as separate coverage of the project-local entry.
  const hostCwd = mkdtempSync(join(tmpdir(), 'fundlix-mcp-host-'));
  try {
    const entry = join(path, 'dist/mcp-cli.mjs');
    const crossCwd = spawnSync(process.execPath, ['--import', guard, entry], {
      cwd: hostCwd, env: {}, encoding: 'utf8', timeout: 5000,
      input: [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
          protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'cross-cwd', version: '1' }
        } },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: {
          name: 'query_data', arguments: { dataset: 'fund-observations.local', query: { operation: 'compare-basis', ...basisQuery } }
        } },
        // The actual installed server must retain the dated sample contract,
        // not just the source-level CLI/stdio parity test.
        ...['2028-02-29', '2028-03-02', '2028-02-30'].map((on, index) => ({
          jsonrpc: '2.0', id: 4 + index, method: 'tools/call', params: {
            name: 'query_data', arguments: { dataset: 'fund-observations.sample', query: sampleNav(on) }
          }
        }))
      ].map((message) => JSON.stringify(message)).join('\n') + '\n'
    });
    assert.equal(crossCwd.status, 0, crossCwd.error?.message ?? crossCwd.stderr);
    assert.equal(crossCwd.stderr, '');
    const frames = crossCwd.stdout.trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(frames.map(({ id }) => id).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
    const replies = new Map(frames.map(({ id, result }) => [id, result]));
    assert.equal(replies.get(1)?.serverInfo.version, pkg.version);
    assert.deepEqual(replies.get(2)?.tools.map(tool => tool.name).sort(), ['describe_data', 'list_data', 'query_data']);
    assert.deepEqual(replies.get(3)?.structuredContent, basisResult);
    const available = replies.get(4);
    assert.ok(!available.isError);
    assert.deepEqual(available.structuredContent, JSON.parse(demo.stdout));
    const { status, observation } = available.structuredContent;
    assert.equal(status, 'available');
    assert.equal(observation.value, '1.2345');
    assert.equal(observation.observedOn, '2028-02-29');
    assert.equal(observation.metric, 'unit-nav');
    assert.equal(observation.currency, 'CNY');
    assert.equal(observation.unit, 'currency-per-share');
    assert.equal(observation.source.identityEvidence, 'synthetic');
    const missing = replies.get(5);
    assert.ok(!missing.isError);
    assert.equal(missing.structuredContent.status, 'missing');
    assert.equal(missing.structuredContent.observation, null);
    const invalid = replies.get(6);
    assert.equal(invalid.isError, true);
    assert.deepEqual(invalid.structuredContent, {
      error: 'FUND_DATA_INVALID_CONTRACT',
      diagnostic: { field: 'query.on', reason: 'invalid-calendar-date' }
    });
    assert.equal(invalid.content[0].text, 'FUND_DATA_INVALID_CONTRACT');
  } finally {
    rmSync(hostCwd, { recursive: true, force: true });
  }
  const mcp = spawnSync(join(root, 'node_modules/.bin/fundlix-data-mcp'), [], {
    cwd: root,
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
    input:
      [
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'package-smoke-test', version: '1' }
          }
        }),
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'query_data',
            arguments: {
              dataset: 'fund-observations.sample',
              query: sampleNav('2028-02-29')
            }
          }
        }),
        JSON.stringify({
          jsonrpc: '2.0', id: 3, method: 'tools/call',
          params: { name: 'list_data', arguments: null }
        }),
        JSON.stringify({
          jsonrpc: '2.0', id: 4, method: 'tools/call',
          params: { name: 'list_data' }
        })
      ].join('\n') + '\n'
  });
  assert.equal(mcp.status, 0, mcp.stderr);
  const mcpReplies = mcp.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(mcpReplies.length, 4);
  const mcpById = new Map(mcpReplies.map((reply) => [reply.id, reply.result]));
  assert.equal(mcpById.size, 4);
  assert.equal(mcpById.get(1).serverInfo.version, pkg.version);
  const mcpResult = mcpById.get(2).structuredContent;
  assert.equal(mcpResult.observation.value, '1.2345');
  assert.equal(mcpResult.observation.source.identityEvidence, 'synthetic');
  assert.equal(mcpById.get(3).isError, true);
  assert.equal(mcpById.get(3).structuredContent.error, 'INVALID_ARGUMENTS');
  assert.deepEqual(mcpById.get(4).structuredContent.items.map(item => item.id), [
    'fund-observations.sample', 'fund-observations.local', 'reference-rates.sofr'
  ]);
  assert.equal(mcpById.get(4).isError, undefined);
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
