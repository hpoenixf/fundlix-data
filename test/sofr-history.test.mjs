import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readSofr, selectSofrAsOf as select } from '../src/index.mts';
const on = '2025-03-07',
  initial = '2025-03-10T08:01:00-04:00',
  revision = '2025-03-10T14:33:00-04:00';
const h = {
  on,
  completeThrough: '2025-03-11T00:00:00Z',
  retrievedAt: '2025-03-11T00:01:00Z',
  source: 'https://example.org/ledger',
  versions: [
    {
      id: 'v2',
      kind: 'revision',
      publishedAt: revision,
      value: '4.36',
      reference: 'https://example.org/revision'
    },
    {
      id: 'v1',
      kind: 'initial',
      publishedAt: initial,
      value: '4.34',
      reference: 'https://example.org/original'
    }
  ]
};
test('only the published vintage can be selected, inclusive and independent of input order', () => {
  assert.equal(select(on, '2025-03-10T12:00:59Z', h).reason, 'not-yet-published');
  const first = select(on, initial, h);
  assert.equal(first.value, '4.34');
  assert.equal(first.version.id, 'v1');
  assert.equal(first.identityEvidence, 'caller-supplied');
  assert.ok(!JSON.stringify(first).includes('4.36'));
  assert.equal(select(on, '2025-03-10T18:32:59.999Z', h).value, '4.34');
  const changed = select(on, revision, h);
  assert.equal(changed.value, '4.36');
  assert.equal(changed.initialPublishedAt, '2025-03-10T12:01:00.000Z');
  assert.equal(changed.version.publishedAt, '2025-03-10T18:33:00.000Z');
  assert.equal(changed.retrievedAt, '2025-03-11T00:01:00.000Z');
});
test('an indicative pre-launch SOFR cannot become a published fixing via a supplied ledger', async () => {
  // The NY Fed explicitly reports no official SOFR for March 29. The value and
  // intraday timestamp below are synthetic, not official historical evidence.
  const publishedAt = '2018-04-03T13:00:00Z';
  const ledger = day => ({
    ...h, on: day, completeThrough: publishedAt, retrievedAt: publishedAt,
    versions: [{ ...h.versions[1], publishedAt, value: '1.80' }]
  });
  for (const day of ['2017-10-02', '2018-03-29', '2018-04-01']) {
    const blind = select(day, publishedAt);
    const supplied = await readSofr(day, { asOf: publishedAt, history: ledger(day) });
    assert.deepEqual(supplied, blind);
    assert.equal(supplied.status, 'missing');
    assert.equal(supplied.reason, 'before-series-start');
    assert.equal(supplied.value, null);
    assert.equal(supplied.version, null);
  }
  const day = '2018-04-02';
  assert.equal(select(day, publishedAt).reason, 'history-unavailable');
  assert.equal(select(day, '2018-04-03T12:59:59Z', ledger(day)).reason, 'not-yet-published');
  assert.equal(select(day, publishedAt, ledger(day)).identityEvidence, 'caller-supplied');
});

test('a supplied SOFR vintage cannot precede or occur on its New York effective date', async (t) => {
  const ledger = (day, publishedAt) => ({
    ...h, on: day, completeThrough: '2025-08-01T00:00:00Z', retrievedAt: '2025-08-01T01:00:00Z',
    versions: [{ ...h.versions[1], publishedAt }]
  });
  for (const [day, publishedAt] of [
    ['2025-03-07', '2025-03-07T03:50:00Z'],
    ['2025-03-07', '2025-03-07T15:00:00Z'],
    ['2025-03-07', '2025-03-08T01:00:00Z'],
    ['2025-01-02', '2025-01-03T04:59:59.999Z'],
    ['2025-07-01', '2025-07-02T03:59:59.999Z']
  ]) {
    await t.test(`${day} / ${publishedAt}`, () => {
      assert.throws(() => select(day, publishedAt, ledger(day, publishedAt)), /INVALID_CONTRACT/);
    });
  }
  for (const [day, publishedAt] of [
    ['2025-01-02', '2025-01-03T13:00:00Z'],
    ['2025-07-01', '2025-07-02T12:00:00Z']
  ]) {
    const source = ledger(day, publishedAt);
    const immediatelyBefore = new Date(Date.parse(publishedAt) - 1).toISOString();
    assert.equal(select(day, immediatelyBefore, source).reason, 'not-yet-published');
    assert.equal(select(day, publishedAt, source).status, 'available');
  }
});
test('no proof of vintage, only a revision or expired coverage gives no value', () => {
  assert.equal(select(on, initial).reason, 'history-unavailable');
  for (const a of [{ versions: [h.versions[0]] }, { completeThrough: initial }, { versions: [] }]) {
    const result = select(on, revision, { ...h, ...a });
    assert.equal(result.value, null);
    assert.equal(result.reason, 'incomplete-history');
  }
  for (const a of [
    { on: '2025-03-06' },
    { source: 'file:///tmp/a' },
    { versions: [...h.versions, h.versions[0]] },
    { retrievedAt: initial }
  ])
    assert.throws(() => select(on, revision, { ...h, ...a }));
});
test('require an explicit instant and disambiguate New York DST folds and gaps', () => {
  for (const s of [
    '2025-02-29T12:00:00Z',
    '2025-03-10T12:00:00',
    '2025-03-09T02:15:00-05:00[America/New_York]',
    '2025-03-10T08:01:00-05:00[America/New_York]',
    '2025-03-01T00:00:00+14:01',
    '2025-03-01T00:00:00-00:00'
  ])
    assert.throws(() => select(on, s), /INVALID_DATE/);
  for (const [offset, hour] of [
    ['04', '05'],
    ['05', '06']
  ])
    assert.equal(
      select(on, '2025-11-02T01:30:00-' + offset + ':00[America/New_York]').asOf,
      '2025-11-02T' + hour + ':30:00.000Z'
    );
});
test('CLI, SDK and both MCP modes replay a supplied history without consulting the latest rate', () => {
  const result = select(on, initial, h);
  const noFetch = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = () => process.exit(77)');
  const call = (args, input) =>
    spawnSync(process.execPath, ['--import', noFetch, 'src/cli.mts', ...args], { encoding: 'utf8', env: {}, input });
  const command = ['sofr', '--on', on, '--as-of', initial];
  const cli = call([...command, '--history', '-'], JSON.stringify(h));
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), result);
  assert.equal(JSON.parse(call(command).stdout).reason, 'history-unavailable');
  const req = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
  const stream =
    req(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'fixture', version: '1' }
    }) +
    req(2, 'tools/call', {
      name: 'query_data',
      arguments: {
        dataset: 'reference-rates.sofr',
        query: { on, asOf: initial, history: h, metric: 'rates.sofr' }
      }
    });
  for (const flags of [[], ['--public-sofr']]) {
    const query = (id, details) => req(id, 'tools/call', { name: 'query_data',
      arguments: { dataset: 'reference-rates.sofr', query: { on, metric: 'rates.sofr', ...details } } });
    const mcp = call(['--mcp-server', ...flags], stream + query(3, { asOf: initial }) +
      query(4, { history: h }) + (flags.length ? '' : query(5, {})));
    assert.equal(mcp.status, 0, 'all of these paths must avoid fetch: ' + mcp.stderr);
    const replies = new Map(mcp.stdout.trim().split('\n').map(line => {
      const { id, result } = JSON.parse(line);
      return [id, result.structuredContent];
    }));
    assert.deepEqual(replies.get(2).observation, result);
    assert.equal(replies.get(3).reason, 'history-unavailable');
    assert.equal(replies.get(4).error, 'INVALID_QUERY');
    if (!flags.length) assert.equal(replies.get(5).error, 'PUBLIC_SOFR_NOT_ENABLED');
  }
});

test('readSofr never falls through to a live request for historical options', async () => {
  const fetchImpl = () => assert.fail('sent a request');
  assert.equal((await readSofr(on, { asOf: initial, fetchImpl })).value, null);
  assert.deepEqual(
    await readSofr(on, { asOf: initial, history: h, fetchImpl }),
    select(on, initial, h)
  );
  await assert.rejects(readSofr(on, { history: h, fetchImpl }), /INVALID_CONTRACT/);
});

test('later historical recalculations are not official SOFR revisions', () => {
  const ledger = (first, update) => ({
    ...h,
    completeThrough: update,
    retrievedAt: update,
    versions: [
      { ...h.versions[1], publishedAt: first },
      { ...h.versions[0], publishedAt: update }
    ]
  });
  // Both instants are March 11 in UTC, but the second is the next New York day.
  const first = '2025-03-11T03:59:59Z';
  const nextNyDay = '2025-03-11T04:00:00Z';
  assert.throws(() => select(on, nextNyDay, ledger(first, nextNyDay)), /INVALID_CONTRACT/);

  // Different UTC dates can still be one New York publication day.
  const beforeMidnightUtc = '2025-03-10T23:59:59Z';
  const afterMidnightUtc = '2025-03-11T00:00:00Z';
  const proof = ledger(beforeMidnightUtc, afterMidnightUtc);
  assert.equal(select(on, beforeMidnightUtc, proof).version.id, 'v1');
  const revised = select(on, afterMidnightUtc, proof);
  assert.equal(revised.version.id, 'v2');
  assert.equal(revised.identityEvidence, 'caller-supplied');
});
