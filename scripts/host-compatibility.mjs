import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export const hostRevision = '61d1ae56f0556d7f4be14ef000f71ec362a129b9';

// Only use committed public files. Keep the caller's working tree and dependencies untouched.
export function verifyHost(root, checkout) {
  const read = (path) =>
    execFileSync('git', ['-C', checkout, 'show', hostRevision + ':' + path], { encoding: 'utf8' });
  const write = (path, source) => writeFileSync(join(root, path), source);
  mkdirSync(join(root, 'src/finance'), { recursive: true });
  mkdirSync(join(root, 'test/fixtures'), { recursive: true });
  for (const path of ['src/sec-edgar-cli.mjs', 'test/fixtures/sec-edgar-annual-revenue.mjs'])
    write(path, read(path));
  const adapter = 'src/finance/sec-edgar-annual-revenue.mts';
  const suite = 'test/sec-edgar-cli.test.mjs';
  const redirect = (file, original) => {
    const code = read(file);
    assert.equal(code.split(original).length, 2, 'check host import before redirecting');
    write(file, code.replace(original, '@fundlix/data'));
  };
  redirect(adapter, '../../packages/fundlix-data/src/sec-edgar-annual-revenue.mts');
  redirect(suite, '../packages/fundlix-data/src/index.mts');
  execFileSync(process.execPath, ['--test', suite], {
    cwd: root,
    stdio: 'inherit',
    env: { PATH: process.env.PATH }
  });
  console.log('Fundlix SEC CLI compatibility', hostRevision);
}
