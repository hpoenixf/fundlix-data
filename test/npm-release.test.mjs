import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, eligible } from '../scripts/npm-release.mjs';

const pkg = JSON.parse(readFileSync('package.json'));
const tag = 'v' + pkg.version;
const missing = version => Response.json('version not found: ' + version, {status:404});

test('only the exact stable tag, scoped name and public repository match', () => {
  validate(pkg, tag);
  for (const invalid of [pkg.version, 'v01.2.3', 'v1.2.3-next', 'v1.2.3+dev', 'v9.8.7', 'main'])
    assert.throws(() => validate(pkg, invalid));
  assert.throws(() => validate({...pkg, version:'1.2.3-next'}, 'v1.2.3-next'));
  assert.throws(() => validate({...pkg, name:'@fundlix/other'}, tag));
  assert.throws(() => validate({...pkg, repository:{url:'other'}}, tag));
});

test('existing versions, release baseline and downgrades never qualify', async () => {
  assert.equal(await eligible('1.2.3', async () => Response.json({})), false);
  assert.equal(await eligible('0.1.0', async () => missing('0.1.0')), false);
  const response = version => async url => url.endsWith('/latest') ?
    Response.json({name:pkg.name,version}) : missing('1.2.3');
  assert.equal(await eligible('1.2.3', response('1.2.4')), false);
  assert.equal(await eligible('1.2.3', response('1.2.2')), true);
});

test('only an exact npm version 404 is absence', async () => {
  for (const status of [301,401,403,404,429,500,503])
    await assert.rejects(eligible('1.2.3',async () => new Response('error',{status})));
  await assert.rejects(eligible('1.2.3',async () => missing('2.0.0')));
  await assert.rejects(eligible('1.2.3',async () => {throw Error('offline')}));
});

test('only the protected tag workflow can request a publishing identity', () => {
  const workflow = readFileSync('.github/workflows/publish.yml','utf8');
  assert.match(workflow, /^on:\n  push:\n    tags: \['v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+'\]\npermissions:/m);
  assert.doesNotMatch(workflow, /pull_request|workflow_dispatch|self-hosted|secrets\./);
  const [verify,publish] = workflow.split('\n  publish:\n');
  assert.doesNotMatch(verify,/id-token:/);
  assert.match(publish,/environment: npm-production/);
  assert.match(publish,/id-token: write/);
  assert.match(publish,/github.ref_protected/);
  assert.match(publish,/needs.verify.outputs.eligible/);
});

test('post-publish check waits for propagation past one minute and stops on unexpected replies', async () => {
  const { waitForPublished } = await import('../scripts/npm-release.mjs');
  const record = {name:pkg.name, version:pkg.version, dist:{integrity:'sha512-demo'}};
  let attempts = 0;
  let waited = 0;
  const delay = async ms => { waited += ms; };
  await waitForPublished(pkg.version, record.dist.integrity, async () =>
    ++attempts <= 14 ? missing(pkg.version) : Response.json(record), delay);
  assert.equal(attempts, 15);
  assert.ok(waited > 60000);
  for (const mismatch of [{name:'@other/data'}, {version:'1.2.3'}, {dist:{integrity:'bad'}}])
    await assert.rejects(waitForPublished(pkg.version, record.dist.integrity,
      async () => Response.json({...record, ...mismatch}), delay));
  attempts = 0;
  waited = 0;
  await assert.rejects(waitForPublished(pkg.version, 'bad', async () => {
    attempts++;
    return missing(pkg.version);
  }, delay), /did not become visible/);
  assert.equal(attempts, 31);
  assert.equal(waited, 300000);
  for (const reply of [missing('8.8.8'), Response.json({}, {status:404}),
    new Response('denied',{status:403}), new Response('busy',{status:503})]) {
    await assert.rejects(waitForPublished(pkg.version, 'bad', async () => reply, delay),
      /Unexpected registry response/);
  }
  assert.equal(waited, 300000);
});

test('only a successful publish starts a new consumer without OIDC', () => {
  const workflow = readFileSync('.github/workflows/publish.yml','utf8');
  const consumer = workflow.split('\n  consumer:\n')[1];
  assert.match(consumer, /needs\.publish\.outputs\.sent == 'true'/);
  assert.match(consumer, /npm run verify:package -- --registry/);
  assert.match(consumer, /needs\.verify\.outputs\.sha256/);
  assert.doesNotMatch(consumer, /id-token|environment:|npm publish/);
});

test('only the anonymous consumer retries an exact npm install index lag after verification', async () => {
  const { installPublished } = await import('../scripts/npm-release.mjs');
  const missing = (target, code = 'ETARGET') => Object.assign(Error('npm install failed'), {
    stdout: Buffer.from(JSON.stringify({error: {code, summary: 'No matching version found for ' + target + '.'}}))
  });
  const exact = pkg.name + '@' + pkg.version;
  let attempts = 0;
  let waited = 0;
  const delay = async ms => { waited += ms; };
  await installPublished(pkg.version, () => {
    if (++attempts < 3) throw missing(exact);
  }, delay);
  assert.equal(attempts, 3);
  assert.equal(waited, 20000);
  for (const error of [
    missing(exact, 'EINTEGRITY'), missing(exact, 'E403'), missing(exact, 'E404'),
    missing('@fundlix/eval@' + pkg.version), missing(pkg.name + '@0.0.1'),
    Object.assign(Error('npm install failed'), {stdout: 'not JSON'}), Error('offline')
  ]) {
    await assert.rejects(installPublished(pkg.version, () => { throw error; }, delay),
      thrown => thrown === error);
  }
  assert.equal(waited, 20000);
  attempts = 0;
  await assert.rejects(installPublished(pkg.version, () => {
    attempts++;
    throw missing(exact);
  }, delay), /npm install failed/);
  assert.equal(attempts, 7);
  assert.equal(waited, 80000);
});

test('a missing exact registry tarball shares the post-verification install retry budget', async () => {
  const { installPublished } = await import('../scripts/npm-release.mjs');
  const url = 'https://registry.npmjs.org/@fundlix/data/-/data-' + pkg.version + '.tgz';
  const failure = (code, summary) => Object.assign(Error('npm install failed'), {
    stdout: Buffer.from(JSON.stringify({ error: { code, summary } }))
  });
  const missing = (u, code = 'E404') => failure(code, 'Not Found - GET ' + u + ' - Not found');
  const index = failure('ETARGET', 'No matching version found for @fundlix/data@' + pkg.version + '.');
  const delays = [];
  const delay = async ms => { delays.push(ms); };
  const transient = [index, missing(url)];
  assert.equal(await installPublished(pkg.version, () => {
    if (transient.length) throw transient.shift();
    return 'installed';
  }, delay), 'installed');
  assert.deepEqual(delays, [10000, 10000]);

  for (const e of [
    missing(url.replace('/data/-/data-', '/eval/-/eval-')),
    missing(url.replace(pkg.version + '.tgz', '0.0.1.tgz')),
    missing(url.replace('registry.npmjs.org', 'registry.example.org')),
    missing(url.slice(0, url.indexOf('/-/'))),
    missing(url + '?other=1'), missing(url, 'E403'), missing(url, 'EINTEGRITY'),
    failure('E404', 'Not found')
  ]) {
    await assert.rejects(installPublished(pkg.version, () => { throw e; }, delay), err => err === e);
  }
  assert.equal(delays.length, 2);

  const permanent = missing(url);
  let tries = 0;
  await assert.rejects(installPublished(pkg.version, () => {
    throw ++tries <= 3 ? index : permanent;
  }, delay), err => err === permanent);
  assert.equal(tries, 7);
  assert.deepEqual(delays.slice(2), Array(6).fill(10000));
});
