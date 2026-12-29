import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { compareFundColumnBasis, compareFundObservations, fundObservation, selectFundObservation, selectFundHistory } from '../src/index.mts';
import { profile, sibling, fundRows, knownBy, levels } from '../examples/research-inputs.mjs';

const sample = JSON.parse(readFileSync(new URL('../examples/fund-observations.v1.json', import.meta.url), 'utf8'));
const nav = sample.observations[0];
const cutoff = '2028-03-01';
const observation = row => ({ kind: 'observation', row });
const record = (row, selectedProfile = profile) => ({ kind: 'fund-record', profile: selectedProfile, row });
const payload = (left, right, knownBy = cutoff) => ({ left, right, knownBy });
const asCli = value => ({ schemaVersion: 'fundlix-fund-column-basis-input@1', ...value });
const asMcp = value => ({ dataset: 'fund-observations.local', query: { operation: 'compare-basis', ...value } });
const callCli = (value, flags = ['--input', '-', '--basis']) => spawnSync(process.execPath, ['src/cli.mts', ...flags], {
  input: JSON.stringify(asCli(value)), env: {}, encoding: 'utf8', timeout: 10000
});
function mcp(requests) {
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    ...requests.map((request, i) => ({ jsonrpc: '2.0', id: i + 2, ...request }))
  ];
  const p = spawnSync(process.execPath, ['src/mcp-cli.mts'], {
    input: messages.map(x => JSON.stringify(x)).join('\n') + '\n', env: {}, encoding: 'utf8', timeout: 15000
  });
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stderr, '');
  return new Map(p.stdout.trim().split('\n').map(line => { const r = JSON.parse(line); return [r.id, r.result]; }));
}
const tool = args => ({ method: 'tools/call', params: { name: 'query_data', arguments: args } });

test('SDK, CLI and existing MCP query_data agree on same basis, share, price/NAV, unknown methods, and cutoff', () => {
  const navRecord = fundRows.find(r => r.metric === 'unit-nav' && r.observedOn === '2025-12-31' && r.revision === 'v1');
  const adjusted = fundRows.find(r => r.metric === 'provider-adjusted');
  const cases = [
    [payload(observation(nav), observation({ ...nav, value: '1.2346', source: { ...nav.source, reference: 'synthetic:other' } })), 'comparable'],
    [payload(record(navRecord), record({ ...navRecord, fund: sibling.fund }, sibling), knownBy), 'incomparable'],
    [payload(observation(nav), observation({ ...sample.observations[1], disclosedOn: nav.disclosedOn })), 'incomparable'],
    [payload(record(adjusted), record(adjusted), knownBy), 'unverified'],
    [payload(observation(nav), observation(nav), '2028-02-29'), 'incomplete'],
    [payload({ kind: 'benchmark', profile, row: levels[0] }, { kind: 'benchmark', profile, row: levels[0] }, knownBy), 'comparable']
  ];
  const result = mcp(cases.map(([value]) => tool(asMcp(value))));
  for (const [i, [value, status]] of cases.entries()) {
    const expected = compareFundColumnBasis(value.left, value.right, value.knownBy);
    assert.equal(expected.status, status);
    const cli = callCli(value);
    assert.equal(cli.status, status === 'comparable' ? 0 : 1, cli.stderr);
    assert.equal(cli.stderr, '');
    assert.deepEqual(JSON.parse(cli.stdout), expected);
    const response = result.get(i + 2);
    assert.equal(response.isError, undefined);
    assert.deepEqual(response.structuredContent, expected);
    assert.deepEqual(JSON.parse(response.content[0].text), expected);
  }
});

test('both local entrypoints keep source references but never treat a caller assertion as verified response identity', () => {
  const asserted = observation({ ...nav, source: { ...nav.source, identityEvidence: 'verified-response' } });
  const expectedColumn = observation({ ...nav, source: { ...nav.source, identityEvidence: 'request-only' } });
  const value = payload(asserted, asserted);
  const expected = compareFundColumnBasis(expectedColumn, expectedColumn, cutoff);
  assert.equal(expected.status, 'unverified');
  const cli = callCli(value);
  assert.equal(cli.status, 1, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), expected);
  assert.deepEqual(mcp([tool(asMcp(value))]).get(2).structuredContent, expected);
});

test('bounded invalid inputs fail without source echo; explicit local operation cannot be routed to another dataset or history', () => {
  const col = observation(nav), value = payload(col, col);
  const bad = [
    [{ ...value, knownBy: '2028-02-30' }, 'FUND_DATA_INVALID_CONTRACT'],
    [{ ...value, left: { ...col, extra: 'DO_NOT_ECHO' } }, 'FUND_DATA_INVALID_CONTRACT'],
    [{ ...value, left: { kind: 'fund-record', profile: {}, row: { observedOn: '2028-02-29' } } }, 'FUND_DATA_INVALID_CONTRACT'],
    [{ ...value, left: observation({ ...nav, source: { ...nav.source, reference: 'x'.repeat(132000) } }) }, 'FUND_DATA_INPUT_TOO_LARGE']
  ];
  const queries = [...bad.map(([input]) => tool(asMcp(input))),
    tool({ ...asMcp(value), dataset: 'fund-observations.sample' }),
    tool({ ...asMcp(value), from: '2028-02-29' }), tool({ ...asMcp(value), observations: [] })];
  const response = mcp(queries);
  for (const [i, [input, error]] of bad.entries()) {
    const result = callCli(input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), error);
    assert.equal(response.get(i + 2).isError, true);
    assert.deepEqual(response.get(i + 2).structuredContent, { error });
    assert.doesNotMatch(JSON.stringify(response.get(i + 2)), /DO_NOT_ECHO/);
  }
  for (let i = bad.length; i < queries.length; i++) {
    assert.equal(response.get(i + 2).isError, true);
    assert.equal(response.get(i + 2).structuredContent.error, 'UNSUPPORTED_QUERY_OPTIONS');
  }
  const extra = callCli(value, ['--input', '-', '--basis', '--tolerance', '0.01']);
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /FUND_DATA_USAGE/);
});

test('long public document locators remain exact across SDK and both local entrypoints', () => {
  // The existing manager examples in README.zh-CN include 258-character PDF
  // URLs. Use a fictional path of the same length; no actual disclosure or
  // network access is part of this test.
  const prefix = 'https://example.invalid/bulletin/';
  const reference = length => prefix + 'x'.repeat(length - prefix.length - 4) + '.pdf';
  const withReference = (row, value) => ({ ...row, source: { ...row.source, reference: value } });
  const row = withReference(nav, reference(258));
  const query = { ...sample.query, knownBy: cutoff };
  assert.deepEqual(fundObservation(row).source, row.source);
  assert.deepEqual(selectFundObservation(query, [row]).observation.source, row.source);
  assert.deepEqual(selectFundHistory(query, [row], row.observedOn).latestAvailable.source, row.source);
  const holding = sample.observations.find(item => item.metric === 'holding-weight');
  const holdingRow = withReference(holding, reference(258));
  const holdingQuery = { fund: holding.fund, metric: holding.metric, on: holding.observedOn, knownBy: null };
  assert.deepEqual(selectFundObservation(holdingQuery, [holdingRow]).observation.source, holdingRow.source);
  assert.equal(fundObservation(withReference(nav, reference(1024))).source.reference, reference(1024));
  for (const bad of [reference(1025), ' ' + reference(258), reference(258) + '\u0000', reference(258) + '\r\n']) {
    assert.throws(() => fundObservation(withReference(nav, bad)), { code: 'FUND_DATA_INVALID_CONTRACT' });
  }
  const input = payload(observation(row), observation(row));
  const expected = compareFundColumnBasis(input.left, input.right, cutoff);
  assert.equal(expected.status, 'comparable');
  assert.equal(expected.left.source.reference, row.source.reference);
  const cli = callCli(input);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), expected);
  assert.deepEqual(mcp([tool(asMcp(input))]).get(2).structuredContent, expected);
});

test('discover basis operation in existing local dataset and tool, keeping exactly three tools and old catalog', () => {
  const response = mcp([{ method: 'tools/list' }, { method: 'tools/call', params: { name: 'list_data' } },
    { method: 'tools/call', params: { name: 'describe_data', arguments: { id: 'fund-observations.local' } } }]);
  assert.deepEqual(response.get(2).tools.map(t => t.name), ['list_data', 'describe_data', 'query_data']);
  const mode = response.get(2).tools[2].inputSchema.properties.query.oneOf.find(x => x.properties.operation?.const === 'compare-basis');
  assert.deepEqual(mode.required, ['operation', 'left', 'right', 'knownBy']);
  const catalog = response.get(3).structuredContent.items;
  assert.deepEqual(catalog.map(x => x.id), ['fund-observations.sample', 'fund-observations.local', 'reference-rates.sofr']);
  assert.deepEqual(response.get(4).structuredContent.basisComparison, catalog[1].basisComparison);
  assert.equal(catalog[1].basisComparison.operation, 'compare-basis');
  assert.equal(catalog[1].basisComparison.resultSchemaVersion, 'fundlix-fund-column-basis@1');
  assert.equal(Object.hasOwn(catalog[0], 'basisComparison'), false);
});


test('ordinary local CLI and MCP preserve values without promoting caller-supplied identity evidence', () => {
  const query = sample.query;
  const asserted = { ...nav, source: { provider: 'example-a', reference: 'synthetic:example-a', identityEvidence: 'verified-response' } };
  const other = { ...asserted, source: { provider: 'example-b', reference: 'synthetic:example-b', identityEvidence: 'verified-response' } };
  const expectedRow = { ...asserted, source: { ...asserted.source, identityEvidence: 'request-only' } };
  const expectedOther = { ...other, source: { ...other.source, identityEvidence: 'request-only' } };
  const fixture = rows => ({ ...sample, observations: rows });
  const local = (args, input) => spawnSync(process.execPath, ['src/cli.mts', ...args], {
    input: JSON.stringify(input), env: {}, encoding: 'utf8', timeout: 10000
  });
  const parse = (result, exit = 0) => {
    assert.equal(result.status, exit, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  const expectedPoint = selectFundObservation(query, [expectedRow]);
  const from = '2028-02-28';
  const expectedHistory = selectFundHistory(query, [expectedRow], from);
  const actualPoint = parse(local(['--input', '-'], fixture([asserted])));
  const actualHistory = parse(local(['--input', '-', '--from', from], fixture([asserted])));
  const base = { dataset: 'fund-observations.local', query, observations: [asserted] };
  const mcpResults = mcp([tool(base), tool({ ...base, from })]);
  const point = mcpResults.get(2).structuredContent;
  const history = mcpResults.get(3).structuredContent;
  assert.deepEqual(actualPoint, expectedPoint);
  assert.deepEqual(point, expectedPoint);
  assert.deepEqual(actualHistory, expectedHistory);
  assert.deepEqual(history.items, expectedHistory.days);
  assert.deepEqual(history.latestAvailable, expectedHistory.latestAvailable);
  assert.equal(history.nextCursor, null);

  const dir = mkdtempSync(join(process.cwd(), '.local-fund-fixture-'));
  try {
    const file = join(dir, 'caller.json');
    writeFileSync(file, JSON.stringify(fixture([asserted])));
    assert.deepEqual(parse(local(['--input', file, '--source', '-'], [other])), selectFundObservation(query, [expectedOther]));
    assert.deepEqual(parse(local(['--input', file, '--source', '-', '--from', from], [other])), selectFundHistory(query, [expectedOther], from));
    const expected = compareFundObservations(query, [expectedRow], [expectedOther]);
    assert.equal(expected.status, 'unverified');
    assert.equal(expected.difference, null);
    assert.deepEqual(parse(local(['--input', file, '--compare', '-'], [other]), 1), expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // A trusted application can still supply already verified response records
  // directly to the SDK. Synthetic and request-only local classifications stay intact.
  assert.equal(compareFundObservations(query, [asserted], [other]).status, 'match');
  for (const row of [nav, expectedRow])
    assert.deepEqual(parse(local(['--input', '-'], fixture([row]))), selectFundObservation(query, [row]));

  const bad = { ...asserted, source: { provider: 'example-a', reference: 'synthetic:example-a' } };
  const rejected = local(['--input', '-'], fixture([bad]));
  assert.equal(rejected.status, 1);
  assert.equal(rejected.stdout, '');
  assert.match(rejected.stderr, /FUND_DATA_INVALID_CONTRACT/);
});
