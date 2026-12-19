import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, delimiter } from 'node:path';
import assert from 'node:assert/strict';

process.env.PATH = dirname(process.execPath) + delimiter + process.env.PATH;
console.log('Consumer runtime', process.version);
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
  execFileSync(
    'npm',
    ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', './' + packed.filename],
    { cwd: root }
  );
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
  console.log(pkg.name, pkg.version, packed.integrity, 'offline consumer passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
