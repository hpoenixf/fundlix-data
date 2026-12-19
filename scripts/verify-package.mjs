import { createHash } from 'node:crypto';
import { retain, waitForPublished } from './npm-release.mjs';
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
  const files = [
    'package.json',
    'LICENSE',
    'README.md',
    'README.zh-CN.md',
    'CHANGELOG.md',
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
      '--cache=' + join(root, 'registry-cache'),
      pkg.name + '@' + pkg.version
    );
  } else install.push('--offline', './' + packed.filename);
  // Never pass a developer login or a staging credential to the public consumer.
  const env = registry
    ? { PATH: process.env.PATH, HOME: root, npm_config_userconfig: join(root, '.npmrc') }
    : process.env;
  execFileSync('npm', install, { cwd: root, env });
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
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
  const demo = invoke();
  assert.equal(demo.status, 0, demo.stderr);
  assert.equal(JSON.parse(demo.stdout).observation.source.identityEvidence, 'synthetic');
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
  writeFileSync(
    join(root, 'consumer.mts'),
    `
 import { readFund, type FundSource, compareFundObservations, type FundComparison } from '@fundlix/data';
 const read: FundSource = async q => { if(q.metric !== 'unit-nav') throw Error('query'); return []; };
 const query = {fund:{market:'SSE',code:'999999',shareClass:null},on:'2026-12-16',knownBy:null,metric:'unit-nav'};
 if((await readFund(query,read)).status !== 'missing') throw Error('missing');
 const comparison: FundComparison = compareFundObservations(query,[],[]);
 if(comparison.status !== 'incomplete') throw Error('comparison');
 import { type FundIdentity, readBankOfCanadaUsdCad,readHiThinkHoldings } from '@fundlix/data';
 const fund:FundIdentity={market:'SSE',code:'999999',shareClass:null};
 if((await readHiThinkHoldings({thscode:fund.code+'.SYN'})).status!=='forbidden')throw Error('missing key');
 if(typeof readBankOfCanadaUsdCad!=='function')throw Error('export');
 `
  );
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
