import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readFund, compareFundObservations, compareFundColumnBasis } from '../src/index.mts';

const file = 'examples/fund-observations.v1.json';
const { query, observations } = JSON.parse(readFileSync(file));
const row = observations[0];
const other = {
  ...row,
  source: { ...row.source, provider: 'manager', reference: 'synthetic:manager' }
};

test('a replacement reader sees one validated immutable query, never the original input or fallback', async () => {
  let calls = 0;
  const load = async (q) => {
    calls++;
    assert.deepEqual(q, query);
    assert.notEqual(q, query);
    assert.ok(Object.isFrozen(q) && Object.isFrozen(q.fund));
    return [other];
  };
  await assert.rejects(readFund({ ...query, secret: 'unused' }, load), /INVALID_CONTRACT/);
  assert.equal(calls, 0);
  const result = await readFund(query, load);
  assert.equal(calls, 1);
  assert.equal(result.observation.source.provider, 'manager');
  assert.equal((await readFund(query, [])).status, 'missing');
  assert.equal(
    (await readFund({ ...query, knownBy: query.on }, observations)).status,
    'not-yet-disclosed'
  );
  await assert.rejects(
    readFund(query, () => {
      throw Error('private');
    }),
    { message: 'FUND_DATA_SOURCE_FAILED' }
  );
  await assert.rejects(
    readFund(query, () => [{ ...other, token: 'private' }]),
    /INVALID_CONTRACT/
  );
  await assert.rejects(readFund(query, [row, other]), /AMBIGUOUS_OBSERVATION/);
});

test('a caller can cancel before dispatch or during a slow read', async () => {
  const controller = new AbortController();
  let calls = 0;
  const read = () =>
    readFund(
      query,
      async (_q, signal) => {
        calls++;
        assert.equal(signal, controller.signal);
        return new Promise(() => {});
      },
      { signal: controller.signal }
    );
  const pending = read();
  controller.abort('private reason');
  await assert.rejects(pending, { message: 'FUND_DATA_CANCELLED' });
  await assert.rejects(read(), { message: 'FUND_DATA_CANCELLED' });
  assert.equal(calls, 1);
});

test('reconciliation preserves both sources, compares decimal values exactly and requires explicit tolerance', () => {
  const compare = (a, b, tolerance) =>
    compareFundObservations(query, [{ ...row, value: a }], [{ ...other, value: b }], tolerance);
  const a = '999999999999.999999999998';
  const b = '999999999999.999999999999';
  const conflict = compare(a, b);
  assert.equal(conflict.status, 'conflict');
  assert.equal(conflict.difference, '0.000000000001');
  assert.equal(conflict.left.observation.value, a);
  assert.equal(conflict.right.observation.value, b);
  assert.equal(conflict.synthetic, true);
  assert.equal(compare(a, b, '0.000000000001').status, 'match');
  assert.equal(compare('0', '0.000').status, 'match');
  assert.equal(compare('0.003', '1.5').difference, '1.497');
  for (const bad of [-1, 'NaN', '1e-3', '-0.1', '0.0000000000001'])
    assert.throws(() => compare('1', '2', bad), /INVALID_TOLERANCE/);
});

test('a comparison never treats incomparable or undisclosed numbers as agreement', () => {
  for (const [replacement, status] of [
    [{ source: row.source }, 'incomparable'],
    [{ source: { ...other.source, identityEvidence: 'request-only' } }, 'unverified'],
    [{ source: { ...other.source, identityEvidence: 'verified-response' } }, 'incomparable'],
    [{ currency: 'USD' }, 'incomparable'],
    [{ status: 'forbidden', value: null }, 'incomplete'],
    [{ status: 'stale', value: null }, 'incomplete'],
    [{ observedOn: '2028-02-28' }, 'incomplete'],
    [{ fund: { ...row.fund, market: 'SZSE' } }, 'incomplete'],
    [observations[1], 'incomplete']
  ]) {
    const result = compareFundObservations(query, [row], [{ ...other, ...replacement }]);
    assert.equal(result.status, status);
    assert.equal(result.difference, null);
  }
  const late = compareFundObservations({ ...query, knownBy: query.on }, [row], [other]);
  assert.equal(late.left.observation.value, null);
  assert.equal(late.status, 'incomplete');
  const real = [row, other].map((x) => ({
    ...x,
    source: { ...x.source, identityEvidence: 'verified-response' }
  }));
  const match = compareFundObservations(query, [real[0]], [real[1]]);
  assert.equal(match.status, 'match');
  assert.equal(match.synthetic, false);
  assert.throws(
    () => compareFundObservations({ ...query, metric: 'holding-weight' }, [], []),
    /UNSUPPORTED_COMPARISON/
  );
});

test('CLI replacement via stdin and comparison are local, bounded and fail closed', () => {
  const run = (args, rows) =>
    spawnSync(process.execPath, ['src/cli.mts', '--input', file, ...args], {
      input: JSON.stringify(rows),
      env: {},
      encoding: 'utf8'
    });
  const replacement = run(['--source', '-'], [{ ...other, value: '0' }]);
  assert.equal(replacement.status, 0, replacement.stderr);
  assert.equal(JSON.parse(replacement.stdout).observation.value, '0');
  const conflict = run(['--compare', '-'], [{ ...other, value: '1.2346' }]);
  assert.equal(conflict.status, 1);
  assert.equal(JSON.parse(conflict.stdout).status, 'conflict');
  const match = run(['--compare', '-', '--tolerance', '0.0001'], [{ ...other, value: '1.2346' }]);
  assert.equal(match.status, 0, match.stderr);
  assert.equal(JSON.parse(match.stdout).status, 'match');
  for (const invalid of [
    Array(257).fill(row),
    'x'.repeat(131073),
    [{ ...row, token: 'private' }]
  ]) {
    const out = run(['--source', '-'], invalid);
    assert.equal(out.status, 1);
    assert.equal(out.stdout, '');
    assert.doesNotMatch(out.stderr, /private/);
  }
});

test('sample round-trips and live holdings commands require explicit access', () => {
  const run = (...args) =>
    spawnSync(process.execPath, ['src/cli.mts', ...args], { env: {}, encoding: 'utf8' });
  const sample = run('--example');
  assert.deepEqual(JSON.parse(sample.stdout), {
    schemaVersion: 'fundlix-fund-observation-fixture@1',
    query,
    observations
  });
  for (const extra of [[], ['bond', 'annual', '2025-12-31', '--known-by', '2026-03-31']]) {
    const result = run('hithink-holdings', '--live', '999999.SYN', ...extra);
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).status, 'forbidden');
  }
  const refused = run('hithink-holdings', '999999.SYN');
  assert.match(refused.stderr, /FUND_DATA_USAGE/);
  const malformed = run('hithink-holdings', '--live', '999999.SYN', 'stock', 'annual');
  assert.match(malformed.stderr, /FUND_DATA_USAGE/);
});

test('simultaneous cancellation and provider failure cannot leak a vendor error', async () => {
  const controller = new AbortController();
  await assert.rejects(
    readFund(
      query,
      () => {
        controller.abort();
        throw Error('secret');
      },
      { signal: controller.signal }
    ),
    { message: 'FUND_DATA_CANCELLED' }
  );
});

test('ETF daily closes compare only matching exchange, date, currency, and unadjusted prices', () => {
  const fund = { market: 'SSE', code: '510300', shareClass: null };
  const on = '2025-01-06';
  const closeQuery = { fund, metric: 'close', on, knownBy: null };
  const left = {
    fund,
    metric: 'close',
    basis: 'close-unadjusted',
    currency: 'CNY',
    unit: 'currency-per-share',
    value: '2.123',
    observedOn: on,
    reportPeriodEnd: null,
    disclosedOn: null,
    retrievedAt: '2025-01-07T00:00:00.000Z',
    status: 'available',
    source: { provider: 'wind', reference: 'synthetic:wind', identityEvidence: 'synthetic' }
  };
  const right = {
    ...left,
    source: { provider: 'other', reference: 'synthetic:control', identityEvidence: 'synthetic' }
  };
  const compare = (other, tolerance) =>
    compareFundObservations(closeQuery, [left], other, tolerance);
  assert.equal(compare([right]).status, 'match');
  assert.equal(compare([{ ...right, value: '2.124' }], '0.001').status, 'match');
  const delta = compare([{ ...right, value: '2.313' }], '0.001');
  assert.equal(delta.status, 'conflict');
  assert.equal(delta.difference, '0.19');
  assert.equal(delta.left.observation.value, '2.123');
  assert.equal(delta.right.observation.value, '2.313');
  assert.equal(delta.synthetic, true);
  for (const [rows, status] of [
    [[{ ...right, fund: { ...fund, market: 'SZSE' } }], 'incomplete'],
    [[{ ...right, observedOn: '2025-01-03' }], 'incomplete'],
    [[{ ...right, status: 'missing', value: null }], 'incomplete'],
    [[{ ...right, status: 'forbidden', value: null }], 'incomplete'],
    [[{ ...right, metric: 'unit-nav', basis: 'per-share-unadjusted' }], 'incomplete'],
    [[{ ...right, currency: 'USD' }], 'incomparable'],
    [[], 'incomplete']
  ]) {
    const result = compare(rows);
    assert.equal(result.status, status);
    assert.equal(result.difference, null);
  }
  assert.throws(() => compare([{ ...right, basis: 'close-forward-adjusted' }]), /INVALID_CONTRACT/);
  for (const value of ['0', '0.000000000000', '-1', '1e-2', 'NaN']) {
    assert.throws(() => compare([{ ...right, value }]), /INVALID_CONTRACT/);
    assert.throws(
      () => compareFundObservations(closeQuery, [{ ...left, value }], [{ ...right, value }]),
      /INVALID_CONTRACT/
    );
  }
});


test('numeric agreement on cumulative or adjusted NAV does not verify the measurement basis', () => {
  for (const [metric, basis] of [['cumulative-nav', 'cumulative'], ['adjusted-nav', 'adjusted']]) {
    const q = { ...query, metric, knownBy: row.disclosedOn };
    const left = { ...row, metric, basis };
    const right = { ...other, metric, basis };
    const explanation = compareFundColumnBasis({ kind: 'observation', row: left },
      { kind: 'observation', row: right }, q.knownBy);
    assert.equal(explanation.status, 'unverified');
    const report = compareFundObservations(q, [left], [right]);
    assert.equal(report.status, 'match'); // numeric result deliberately unchanged
    assert.equal(report.difference, '0');
    assert.equal(report.measurementBasis, 'unverified');
    assert.equal(report.measurementBasisReason, 'adjustment-or-income-method-unspecified');
    assert.equal(report.left.observation.value, left.value);
    assert.equal(report.right.observation.value, right.value);
    const conflict = compareFundObservations(q, [left], [{ ...right, value: '1.5' }]);
    assert.equal(conflict.status, 'conflict');
    assert.equal(conflict.measurementBasis, explanation.status);
    assert.equal(conflict.measurementBasisReason, report.measurementBasisReason);
    const missing = compareFundObservations(q, [left], []);
    assert.equal(missing.status, 'incomplete');
    assert.equal(missing.difference, null);
    assert.equal(missing.measurementBasis, 'unverified');
  }
  const comparable = compareFundObservations(query, [row], [other]);
  assert.equal(comparable.status, 'match');
  assert.equal(Object.hasOwn(comparable, 'measurementBasis'), false);
});

test('CLI keeps numeric exit codes and carries the same unverified-method warning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fundlix-basis-'));
  try {
    const path = join(dir, 'sample.json');
    for (const [metric, basis] of [['cumulative-nav', 'cumulative'], ['adjusted-nav', 'adjusted']]) {
      const q = { ...query, metric, knownBy: row.disclosedOn };
      const left = { ...row, metric, basis };
      const right = { ...other, metric, basis };
      writeFileSync(path, JSON.stringify({ schemaVersion: 'fundlix-fund-observation-fixture@1',
        query: q, observations: [left] }));
      for (const [value, code] of [[right.value, 0], ['1.5', 1]]) {
        const remote = [{ ...right, value }];
        const out = spawnSync(process.execPath, ['src/cli.mts', '--input', path, '--compare', '-'], {
          input: JSON.stringify(remote), env: {}, encoding: 'utf8'
        });
        assert.equal(out.status, code, out.stderr);
        const parsed = JSON.parse(out.stdout);
        assert.deepEqual(parsed, compareFundObservations(q, [left], remote));
        assert.equal(parsed.measurementBasis, 'unverified');
        assert.equal(parsed.measurementBasisReason, 'adjustment-or-income-method-unspecified');
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
