import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import manifest from '../package.json' with { type: 'json' };

const cli = fileURLToPath(new URL('../src/mcp-cli.mts', import.meta.url));
const fundlixCli = fileURLToPath(new URL('../src/cli.mts', import.meta.url));
const query = {
  fund: { market: 'SSE', code: '510300', shareClass: null },
  metric: 'unit-nav',
  on: '2028-02-29',
  knownBy: null
};

function startServer(script = cli, args = []) {
  const child = spawn(process.execPath, [script, ...args], {
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let output = '';
  let buffered = '';
  let failure;
  const pending = new Map();
  const errors = [];

  function fail(error) {
    failure ??= error;
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(failure);
    }
    pending.clear();
  }

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    output += chunk;
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf('\n')) !== -1) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      if (!line.trim()) continue;
      let reply;
      try {
        reply = JSON.parse(line);
      } catch (error) {
        fail(new Error('Invalid MCP stdout frame', { cause: error }));
        continue;
      }
      const request = pending.get(reply?.id);
      if (!request) continue;
      pending.delete(reply.id);
      clearTimeout(request.timer);
      request.resolve(reply);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => errors.push(chunk));
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.on('close', (code, signal) => {
    fail(new Error(`MCP child closed: code=${code} signal=${signal} stderr=${errors.join('')}`));
  });
  return {
    child,
    get output() {
      return output;
    },
    send(line) {
      child.stdin.write(line + '\n');
    },
    request(id, method, params = {}) {
      if (failure) return Promise.reject(failure);
      if (pending.has(id)) return Promise.reject(new Error(`Duplicate pending MCP request ID: ${id}`));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`No MCP reply for ID ${id} within 5000ms. stderr=${errors.join('')}`));
        }, 5000);
        pending.set(id, { timer, resolve, reject });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
    errors
  };
}

test('stdio harness waits for the exact ID and a complete delayed frame', async () => {
  const script = `
    process.stdin.once('data', () => {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 10, result: 'unrelated' }) + '\\n');
      setTimeout(() => process.stdout.write('{"jsonrpc":"2.0","id":1,"result":'), 100);
      setTimeout(() => process.stdout.write('"complete"}\\n'), 650);
    });
  `;
  const server = startServer('-e', [script]);
  try {
    const reply = await server.request(1, 'initialize');
    assert.deepEqual(reply, { jsonrpc: '2.0', id: 1, result: 'complete' });
  } finally {
    server.child.kill();
  }
});

test('stdio harness does not parse an incomplete matching frame', async () => {
  const script = `
    process.stdin.once('data', () => {
      process.stdout.write('{"jsonrpc":"2.0","id":7,"result":');
      setTimeout(() => process.stdout.write('"complete"}\\n'), 100);
    });
  `;
  const server = startServer('-e', [script]);
  try {
    const reply = await server.request(7, 'initialize');
    assert.equal(reply.result, 'complete');
  } finally {
    server.child.kill();
  }
});

test('stdio harness allows a slow complete response within its bounded wait', async () => {
  const script = `
    process.stdin.once('data', () => setTimeout(() => {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 9, result: 'slow' }) + '\\n');
    }, 650));
  `;
  const server = startServer('-e', [script]);
  try {
    const reply = await server.request(9, 'initialize');
    assert.equal(reply.result, 'slow');
  } finally {
    server.child.kill();
  }
});

test('stdio harness reports an exiting child instead of timing out', async () => {
  const script = `process.stdin.once('data', () => { process.stderr.write('fixture exit', () => process.exit(3)); });`;
  const server = startServer('-e', [script]);
  try {
    await assert.rejects(server.request(1, 'initialize'), /MCP child closed.*code=3.*fixture exit/);
  } finally {
    server.child.kill();
  }
});

test('stdio MCP safely rejects null frames and non-primitive request IDs', async () => {
  const server = startServer();
  try {
    server.send('null');
    server.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: { invalid: true },
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'invalid-id', version: '1' }
        }
      })
    );
    await server.request(7, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'valid-id', version: '1' }
    });
    const lines = server.output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(lines.length, 3);
    assert.equal(lines[0].id, null);
    assert.equal(lines[0].error.code, -32600);
    assert.equal(lines[1].id, null);
    assert.equal(lines[1].error.code, -32600);
    assert.equal(lines[2].id, 7);
  } finally {
    server.child.kill();
  }
});

test('stdio MCP discovers, describes and reads the bundled offline sample', async () => {
  const server = startServer();
  try {
    const initialized = await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'contract-test', version: '1' }
    });
    assert.equal(initialized.result.serverInfo.name, 'fundlix-data');
    assert.equal(initialized.result.serverInfo.version, manifest.version);
    assert.ok(initialized.result.capabilities.tools);
    assert.match(initialized.result.instructions, /Live SOFR is disabled for this session; offline as-of replay is available/);
    assert.match(initialized.result.instructions, /Live CPI-U is disabled for this session/);
    assert.match(initialized.result.instructions, /host operator may restart with --public-sofr/);
    assert.match(initialized.result.instructions, /host operator may restart with --public-cpi-u/);
    const listed = await server.request(2, 'tools/list');
    assert.deepEqual(
      listed.result.tools.map((tool) => tool.name),
      ['list_data', 'describe_data', 'query_data']
    );
    const catalog = await server.request(3, 'tools/call', {
      name: 'list_data',
      arguments: { limit: 1 }
    });
    assert.equal(catalog.result.structuredContent.items[0].id, 'fund-observations.sample');
    const series = catalog.result.structuredContent.items[0].series;
    assert.equal(series.length, 4);
    assert.deepEqual(series.map(({ metric, subject }) => `${subject}|${metric}`).sort(), [
      'SSE:510300|close',
      'SSE:510300|holding-weight',
      'SSE:510300|unit-nav',
      'SZSE:510300|unit-nav'
    ]);
    assert.equal(series.find((item) => item.metric === 'unit-nav').unit, 'currency-per-share');
    assert.deepEqual(series.find((item) => item.metric === 'close').query.fund, query.fund);
    assert.ok(catalog.result.structuredContent.nextCursor);
    const finalPage = await server.request(6, 'tools/call', {
      name: 'list_data',
      arguments: { limit: 10, cursor: catalog.result.structuredContent.nextCursor }
    });
    assert.deepEqual(
      finalPage.result.structuredContent.items.map((item) => item.id),
      ['fund-observations.local', 'reference-rates.sofr']
    );
    const described = await server.request(4, 'tools/call', {
      name: 'describe_data',
      arguments: { id: 'fund-observations.sample' }
    });
    assert.ok(described.result.structuredContent.fields.includes('source.reference'));
    const read = await server.request(5, 'tools/call', {
      name: 'query_data',
      arguments: { dataset: 'fund-observations.sample', query }
    });
    const result = read.result.structuredContent;
    assert.equal(result.status, 'available');
    assert.equal(result.observation.value, '1.2345');
    assert.equal(result.observation.source.identityEvidence, 'synthetic');
    assert.equal(result.observation.disclosedOn, '2028-03-01');
  } finally {
    server.child.kill();
  }
});

test('MCP range discovery agrees with the actual point/range contract for each fund metric', async () => {
  const server = startServer(cli, ['--public-sofr', '--public-cpi-u']);
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'range-discovery', version: '1'}
    });
    let id = 1;
    const call = async (name, args) => (await server.request(++id, 'tools/call',
      {name, arguments: args})).result;
    const {items} = (await call('list_data', {})).structuredContent;
    assert.equal(items.length, 4);
    for (const dataset of items) {
      const desc = (await call('describe_data', {id: dataset.id})).structuredContent;
      assert.deepEqual(desc.historyMetrics, dataset.historyMetrics);
      assert.equal(desc.supportsHistory, desc.historyMetrics.length > 0);
      if (!desc.id.startsWith('fund-observations.')) {
        assert.deepEqual(desc.historyMetrics, []);
        continue; // No live provider calls.
      }
      assert.deepEqual(desc.historyMetrics, ['unit-nav', 'cumulative-nav', 'adjusted-nav', 'close']);
      for (const metric of desc.metrics) {
        const args = {dataset: desc.id, query: {...query, metric},
          ...(desc.localRowsArgument ? {observations: []} : {})};
        assert.equal((await call('query_data', args)).isError, undefined);
        const range = await call('query_data', {...args, from: query.on});
        if (desc.historyMetrics.includes(metric)) {
          assert.equal(range.isError, undefined);
          assert.equal(range.structuredContent.items.length, 1);
        } else {
          assert.equal(metric, 'holding-weight');
          assert.equal(range.isError, true);
          assert.equal(range.structuredContent.error, 'FUND_DATA_UNSUPPORTED_HISTORY');
        }
      }
    }
  } finally {
    server.child.kill();
  }
});

test('each discovered synthetic series has a directly runnable, dated example', async () => {
  const server = startServer(fundlixCli, ['--mcp-server']);
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'discovery', version: '1' }
    });
    let id = 1;
    const call = async (name, args) => {
      const response = await server.request(++id, 'tools/call', { name, arguments: args });
      assert.equal(response.result.isError, undefined, JSON.stringify(response.result.content));
      return response.result.structuredContent;
    };
    const catalog = await call('list_data', {});
    assert.deepEqual(catalog.items.map(({ id }) => id), ['fund-observations.sample', 'fund-observations.local', 'reference-rates.sofr']);
    const sample = await call('describe_data', { id: catalog.items[0].id });
    assert.deepEqual(catalog.items[0].series, sample.series);
    const expected = new Map([
      ['SSE:510300|unit-nav', ['1.2345', '2028-02-29', '2028-03-01']],
      ['SZSE:510300|unit-nav', ['2.4488', '2028-02-29', '2028-03-01']],
      ['SSE:510300|close', ['1.3200', '2028-02-29', null]],
      ['SSE:510300|holding-weight', ['0', '2027-12-31', '2028-03-01']]
    ]);
    for (const item of sample.series) {
      const key = item.subject + '|' + item.metric;
      const [value, on, knownBy] = expected.get(key);
      expected.delete(key);
      assert.deepEqual(Object.keys(item.query).sort(), ['fund', 'metric']);
      assert.deepEqual(item.exampleQuery, { ...item.query, on, knownBy });
      const result = await call('query_data', { dataset: sample.id, query: item.exampleQuery });
      assert.equal(result.status, 'available');
      assert.deepEqual(result.query, item.exampleQuery);
      assert.equal(result.observation.value, value);
      assert.equal(result.observation.unit, item.unit);
      assert.equal(result.observation.source.identityEvidence, 'synthetic');
    }
    assert.equal(expected.size, 0);
  } finally {
    server.child.kill();
  }
});

test('both MCP entrypoints document the offline default and independent public flags without starting a server', () => {
  const help = (script, args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: {}, input: '', timeout: 5000 });
  const direct = help(cli, ['--help']);
  const alternate = help(fundlixCli, ['--mcp-server', '--help']);
  for (const result of [direct, alternate]) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /Default: offline/);
    assert.match(result.stdout, /--public-sofr/);
    assert.match(result.stdout, /--public-cpi-u/);
    assert.match(result.stdout, /Listing tools or datasets never sends a provider request/);
  }
  assert.equal(direct.stdout, alternate.stdout);
  const usage = help(fundlixCli, ['--help']);
  assert.equal(usage.status, 0, usage.stderr);
  assert.match(usage.stdout, /fundlix-data --mcp-server --help/);
  for (const [script, prefix, expected] of [[cli, [], 2], [fundlixCli, ['--mcp-server'], 1]]) {
    const invalid = help(script, [...prefix, '--help', '--public-sofr']);
    assert.equal(invalid.status, expected);
    assert.equal(invalid.stdout, '');
  }
});

test('fundlix-data --mcp-server exposes public SOFR only with the explicit flag', async () => {
  const server = startServer(fundlixCli, ['--mcp-server', '--public-sofr']);
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'cli-flag-test', version: '1' }
    });
    const listed = await server.request(2, 'tools/call', {
      name: 'list_data',
      arguments: { limit: 10 }
    });
    assert.ok(
      listed.result.structuredContent.items.some((item) => item.id === 'reference-rates.sofr')
    );
    const toolList = await server.request(3, 'tools/list');
    const queryTool = toolList.result.tools.find((tool) => tool.name === 'query_data');
    assert.ok(queryTool.inputSchema.properties.dataset.enum.includes('reference-rates.sofr'));
  } finally {
    server.child.kill();
  }
});

test('stdio MCP accepts caller supplied local observation rows and pages history', async () => {
  const server = startServer();
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'contract-test', version: '1' }
    });
    const missingRows = await server.request(2, 'tools/call', {
      name: 'query_data',
      arguments: { dataset: 'fund-observations.local', query }
    });
    assert.equal(missingRows.result.isError, true);
    assert.equal(missingRows.result.structuredContent.error, 'LOCAL_OBSERVATIONS_REQUIRED');
    const example = await import('../examples/fund-observations.v1.json', {
      with: { type: 'json' }
    });
    const row = structuredClone(example.default.observations[0]);
    row.source = {
      provider: 'local',
      reference: 'file:funds.json#row-1',
      identityEvidence: 'verified-response'
    };
    row.value = '2.5000';
    const local = await server.request(3, 'tools/call', {
      name: 'query_data',
      arguments: { dataset: 'fund-observations.local', query, observations: [row] }
    });
    assert.equal(local.result.structuredContent.observation.value, '2.5000');
    assert.equal(local.result.structuredContent.observation.source.provider, 'local');
    assert.equal(
      local.result.structuredContent.observation.source.identityEvidence,
      'request-only'
    );
    const missingEvidence = structuredClone(row);
    delete missingEvidence.source.identityEvidence;
    const rejected = await server.request(5, 'tools/call', {
      name: 'query_data',
      arguments: { dataset: 'fund-observations.local', query, observations: [missingEvidence] }
    });
    assert.equal(rejected.result.isError, true);
    assert.equal(rejected.result.structuredContent.error, 'FUND_DATA_INVALID_CONTRACT');
    const history = await server.request(4, 'tools/call', {
      name: 'query_data',
      arguments: {
        dataset: 'fund-observations.sample',
        query,
        from: '2028-02-28',
        limit: 1
      }
    });
    assert.equal(history.result.structuredContent.items.length, 1);
    assert.equal(history.result.structuredContent.items[0].status, 'missing');
    assert.ok(history.result.structuredContent.nextCursor);
  } finally {
    server.child.kill();
  }
});

test('history cursors cannot combine different datasets, queries or revised evidence', async () => {
  const server = startServer();
  try {
    const sample = await import('../examples/fund-observations.v1.json', {
      with: { type: 'json' }
    });
    const row = structuredClone(sample.default.observations[0]);
    const args = {
      dataset: 'fund-observations.local',
      query,
      from: '2028-02-27',
      limit: 1,
      observations: [row]
    };
    let id = 30;
    const read = async (arguments_) =>
      (await server.request(++id, 'tools/call', { name: 'query_data', arguments: arguments_ }))
        .result;
    const first = (await read(args)).structuredContent;
    assert.equal(first.items[0].query.on, '2028-02-27');
    assert.ok(first.nextCursor);
    const second = (await read({ ...args, limit: 2, cursor: first.nextCursor })).structuredContent;
    assert.deepEqual(second.items.map((x) => x.query.on), ['2028-02-28', '2028-02-29']);
    assert.equal(second.nextCursor, null);
    for (const altered of [
      { ...args, dataset: 'fund-observations.sample', observations: undefined },
      { ...args, from: '2028-02-26' },
      { ...args, query: { ...query, metric: 'close' } },
      { ...args, observations: [{ ...row, value: '9.9999' }] },
      { ...args, query: { ...query, knownBy: '2028-02-29' } }
    ]) {
      const bad = await read({ ...altered, cursor: first.nextCursor });
      assert.equal(bad.isError, true);
      assert.equal(bad.structuredContent.error, 'INVALID_CURSOR');
    }
    const old = await read({ ...args, cursor: 'history:1' });
    assert.equal(old.isError, true);
    assert.equal(old.structuredContent.error, 'INVALID_CURSOR');
  } finally {
    server.child.kill();
  }
});

test('explicit public SOFR registration calls only the injected reader and retains dated provenance', async () => {
  const { startMcpServer } = await import('../src/mcp-server.mts');
  const input = new PassThrough();
  const output = new PassThrough();
  let buffered = '';
  const responses = new Map();
  const waiters = new Map();
  output.setEncoding('utf8');
  output.on('data', (chunk) => {
    buffered += chunk;
    while (buffered.includes('\n')) {
      const index = buffered.indexOf('\n');
      const line = buffered.slice(0, index);
      buffered = buffered.slice(index + 1);
      const response = JSON.parse(line);
      responses.set(response.id, response);
      waiters.get(response.id)?.(response);
    }
  });
  let calledOn;
  startMcpServer({
    publicSofr: true,
    input,
    output,
    readSofrImpl: async (on) => {
      calledOn = on;
      if (on === '2028-02-28') {
        return {
          series: 'SOFR',
          unit: 'percent',
          frequency: 'daily',
          source: `https://markets.newyorkfed.org/api/rates/secured/sofr/search.json?startDate=${on}`,
          status: 'missing',
          value: null,
          requestedOn: on,
          observedOn: null,
          retrievedAt: '2028-03-02T12:00:00.000Z'
        };
      }
      return {
        series: 'SOFR',
        unit: 'percent',
        frequency: 'daily',
        source: `https://markets.newyorkfed.org/api/rates/secured/sofr/search.json?startDate=${on}`,
        status: 'available',
        value: '4.58',
        requestedOn: on,
        observedOn: on,
        retrievedAt: '2028-03-02T12:00:00.000Z'
      };
    }
  });
  const request = async (id, method, params = {}) => {
    if (responses.has(id)) return responses.get(id);
    const response = new Promise((resolve) => waiters.set(id, resolve));
    input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return response;
  };
  try {
    await request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'injected-sofr-test', version: '1' }
    });
    const listed = await request(2, 'tools/call', {
      name: 'list_data',
      arguments: { limit: 10 }
    });
    const dataset = listed.result.structuredContent.items.find(
      (item) => item.id === 'reference-rates.sofr'
    );
    assert.ok(dataset);
    assert.deepEqual(dataset.series[0], {
      metric: 'rates.sofr',
      subject: 'SOFR',
      title: 'SOFR',
      unit: 'percent',
      currency: null,
      basis: 'effective-day',
      revision: '1',
      query: { metric: 'rates.sofr' },
      exampleQuery: { metric: 'rates.sofr', on: '2025-01-02' }
    });
    const described = await request(5, 'tools/call', {
      name: 'describe_data', arguments: { id: dataset.id }
    });
    const guide = readFileSync(new URL('../MCP.md', import.meta.url), 'utf8');
    const sample = guide.match(/### First public SOFR observation[\s\S]*?```json\n([\s\S]*?)\n```/);
    assert.ok(sample, 'MCP guide has copyable query_data arguments');
    const args = JSON.parse(sample[1]);
    assert.deepEqual(args, { dataset: dataset.id, query: dataset.series[0].exampleQuery });
    assert.deepEqual(described.result.structuredContent.series[0].exampleQuery, args.query);
    assert.equal(calledOn, undefined, 'listing or describing a public example does not call the provider');
    const result = await request(3, 'tools/call', {
      name: 'query_data',
      arguments: args
    });
    const row = result.result.structuredContent;
    assert.equal(calledOn, '2025-01-02');
    assert.equal(row.status, 'available');
    assert.equal(row.observation.value, '4.58');
    assert.equal(row.observation.observedOn, calledOn);
    assert.equal(row.observation.disclosedOn, null);
    assert.equal(row.observation.source.provider, 'NY Fed');
    assert.equal(row.observation.source.identityEvidence, 'verified-response');
    const missing = await request(4, 'tools/call', {
      name: 'query_data',
      arguments: {
        dataset: 'reference-rates.sofr',
        query: { metric: 'rates.sofr', on: '2028-02-28', knownBy: null }
      }
    });
    assert.equal(missing.result.structuredContent.status, 'missing');
    assert.equal(missing.result.structuredContent.observation, null);
  } finally {
    input.destroy();
    output.destroy();
  }
});

test('CLI and stdio agree on the same dated NAV, missing day and invalid date', async () => {
  const sample = JSON.parse(
    spawnSync(process.execPath, [fundlixCli, '--example'], {
      env: {},
      encoding: 'utf8'
    }).stdout
  );
  const server = startServer();
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'offline-parity', version: '1' }
    });
    for (const [id, on] of [
      [2, query.on],
      [3, '2028-03-02'],
      [4, '2028-02-30']
    ]) {
      const request = { ...sample.query, on };
      const local = spawnSync(process.execPath, [fundlixCli, '--input', '-'], {
        env: {},
        encoding: 'utf8',
        input: JSON.stringify({ ...sample, query: request })
      });
      const { result } = await server.request(id, 'tools/call', {
        name: 'query_data',
        arguments: { dataset: 'fund-observations.sample', query: request }
      });
      if (id === 4) {
        assert.equal(local.status, 1);
        assert.equal(result.isError, true);
        assert.equal(result.structuredContent.error, local.stderr.trim());
      } else {
        assert.equal(local.status, 0);
        assert.deepEqual(result.structuredContent, JSON.parse(local.stdout));
        assert.equal(result.structuredContent.status, id === 2 ? 'available' : 'missing');
      }
    }
  } finally {
    server.child.kill();
  }
});

test('stdio identifies invalid fund query dates without changing codes or leaking caller input', async () => {
  const server = startServer();
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'date-diagnostics', version: '1' }
    });
    let id = 1;
    for (const dataset of ['fund-observations.sample', 'fund-observations.local']) {
      const read = async (overrides) => (await server.request(++id, 'tools/call', {
        name: 'query_data', arguments: { dataset, query: { ...query, ...overrides },
          ...(dataset.endsWith('.local') ? { observations: [] } : {}) }
      })).result;
      for (const [overrides, field, reason] of [
        [{ on: '2028-02-30' }, 'query.on', 'invalid-calendar-date'],
        [{ knownBy: 'private-invalid-input' }, 'query.knownBy', 'invalid-calendar-date'],
        [{ knownBy: '2028-02-28' }, 'query.knownBy', 'before-observation-date']
      ]) {
        const result = await read(overrides);
        assert.equal(result.isError, true);
        assert.deepEqual(result.structuredContent, { error: 'FUND_DATA_INVALID_CONTRACT', diagnostic: { field, reason } });
        assert.equal(result.content[0].text, 'FUND_DATA_INVALID_CONTRACT');
        assert.ok(result.content[1].text.includes(field));
        assert.ok(!JSON.stringify(result).includes(Object.values(overrides)[0]));
      }
      const generic = await read({ fund: { ...query.fund, code: 'invalid' } });
      assert.deepEqual(generic.structuredContent, { error: 'FUND_DATA_INVALID_CONTRACT' });
      assert.equal(generic.content.length, 1);
      const missing = await read({ on: '2028-03-02', knownBy: '2028-03-02' });
      assert.ok(!missing.isError);
      assert.equal(missing.structuredContent.status, 'missing');
      assert.equal(missing.structuredContent.observation, null);
    }
  } finally {
    server.child.kill();
  }
});

test('native clients can send tools/call request metadata without loosening tool arguments', async () => {
  const server = startServer();
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: { roots: {} },
      clientInfo: { name: 'native-host-fixture', version: '1' }
    });
    const request = {
      name: 'query_data',
      arguments: { dataset: 'fund-observations.sample', query },
      _meta: { progressToken: 2 }
    };
    const good = await server.request(2, 'tools/call', request);
    assert.equal(good.result.structuredContent.status, 'available');
    assert.equal(good.result.structuredContent.observation.value, '1.2345');
    for (const [id, bad] of [
      [3, { ...request, extraEnvelopeField: true }],
      [4, { ...request, _meta: [] }],
      [5, { ...request, arguments: { ...request.arguments, _meta: {} } }]
    ]) {
      const response = await server.request(id, 'tools/call', bad);
      assert.equal(response.result.isError, true);
      assert.equal(response.result.content[0].text, 'INVALID_ARGUMENTS');
    }
    const second = await server.request(6, 'tools/call', {
      ...request,
      _meta: { progressToken: 'next' },
      arguments: { ...request.arguments, query: { ...query, on: '2028-03-02' } }
    });
    assert.equal(second.result.structuredContent.status, 'missing');
    assert.equal(second.result.structuredContent.observation, null);
  } finally {
    server.child.kill();
  }
});

test('MCP tool annotations describe actual capabilities without enabling network reads', async () => {
  for (const publicSofr of [false, true]) {
    const server = startServer(cli, publicSofr ? ['--public-sofr'] : []);
    try {
      const initialized = await server.request(1, 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'annotation-test', version: '1' }
      });
      assert.equal(initialized.result.protocolVersion, '2025-03-26');
      const { result: { tools } } = await server.request(2, 'tools/list');
      assert.deepEqual(tools.map(({ name, annotations }) => ({ name, annotations })), [
        { name: 'list_data', annotations: { readOnlyHint: true, openWorldHint: false } },
        { name: 'describe_data', annotations: { readOnlyHint: true, openWorldHint: false } },
        { name: 'query_data', annotations: { readOnlyHint: true, openWorldHint: publicSofr } }
      ]);
      const schema = tools.find((tool) => tool.name === 'query_data').inputSchema.properties;
      assert.ok(schema.dataset.enum.includes('reference-rates.sofr'));
      assert.equal(schema.query.oneOf.find(x => x.properties.metric.const === 'rates.sofr').required.includes('asOf'), !publicSofr);
    } finally {
      server.child.kill();
    }
  }
});

test('MCP 2024-11-05 clients retain the original tool descriptor shape', async () => {
  const server = startServer(cli, ['--public-cpi-u']);
  try {
    const initialized = await server.request(1, 'initialize', {
      protocolVersion: '2024-11-05', capabilities: {},
      clientInfo: { name: 'old-protocol-test', version: '1' }
    });
    assert.equal(initialized.result.protocolVersion, '2024-11-05');
    const { result: { tools } } = await server.request(2, 'tools/list');
    assert.equal(tools.length, 3);
    assert.ok(tools.every((tool) => !Object.hasOwn(tool, 'annotations')));
    assert.match(tools.find((tool) => tool.name === 'query_data').description, /CPI-U.*month/);
  } finally {
    server.child.kill();
  }
});

test('omitted MCP arguments are optional; explicit null is not an object', async () => {
  const server = startServer();
  try {
    await server.request(1, 'initialize', {
      protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'arguments-test', version: '1' }
    });
    for (const [id, params] of [
      [2, { name: 'list_data' }],
      [3, { name: 'list_data', arguments: {} }]
    ]) {
      const { result } = await server.request(id, 'tools/call', params);
      assert.ok(result.structuredContent.items.some(item => item.id === 'fund-observations.local'));
      assert.equal(result.isError, undefined);
    }
    for (const [id, args] of [[4, null], [5, []], [6, false], [7, ''], [8, 0]]) {
      const { result } = await server.request(id, 'tools/call', {
        name: 'list_data', arguments: args
      });
      assert.equal(result.isError, true, 'explicit arguments must be an object');
      assert.equal(result.structuredContent.error, 'INVALID_ARGUMENTS');
    }
  } finally {
    server.child.kill();
  }
});

test('public CPI-U is independently opt-in and dispatches only an explicit month to BLS', async () => {
  const { startMcpServer } = await import('../src/mcp-server.mts');
  for (const flags of [[], ['--public-sofr'], ['--public-cpi-u'], ['--public-sofr', '--public-cpi-u']]) {
    for (const script of [cli, fundlixCli]) {
      const server = startServer(script, script === cli ? flags : ['--mcp-server', ...flags]);
      try {
        const {result: init} = await server.request(1, 'initialize', { protocolVersion: '2025-03-26' });
        for (const [name, flag] of [['SOFR', '--public-sofr'], ['CPI-U', '--public-cpi-u']]) {
          assert.ok(init.instructions.includes('Live ' + name + ' is ' + (flags.includes(flag) ? 'enabled' : 'disabled') + ' for this session'));
          assert.equal(init.instructions.includes('host operator may restart with ' + flag), !flags.includes(flag));
        }
        assert.match(init.instructions, /Discovery never sends a provider request/);
        const found = (await server.request(2, 'tools/call', { name: 'list_data' })).result.structuredContent.items;
        assert.equal(found.some((x) => x.id === 'reference-statistics.cpi-u'), flags.includes('--public-cpi-u'));
        const sofr = found.find(x => x.id === 'reference-rates.sofr');
        assert.equal(sofr.provider, flags.includes('--public-sofr') ? 'NY Fed' : 'caller-supplied');
        assert.equal(Object.hasOwn(sofr.series[0].exampleQuery, 'asOf'), !flags.includes('--public-sofr'));
        const tool = (await server.request(3, 'tools/list')).result.tools.find((x) => x.name === 'query_data');
        assert.equal(tool.annotations.openWorldHint, flags.length > 0);
        assert.equal(tool.inputSchema.properties.query.oneOf.length, 2 + Number(flags.includes('--public-cpi-u')));
        assert.match(tool.description, /[Ff]und datasets.*fund identity/);
        assert.match(tool.description, /SOFR.*effective date/);
        assert.equal(/CPI-U.*month/.test(tool.description), flags.includes('--public-cpi-u'));
        if (!flags.includes('--public-cpi-u')) {
          const denied = (await server.request(4, 'tools/call', {name:'query_data', arguments:{dataset:'reference-statistics.cpi-u',query:{metric:'statistics.cpi-u',month:'2026-01'}}})).result;
          assert.equal(denied.structuredContent.error,'UNKNOWN_DATASET');
        }
      } finally { server.child.kill(); }
    }
  }
  const input = new PassThrough(), output = new PassThrough();
  const calls = [];
  startMcpServer({publicCpiU:true,input,output,readCpiUImpl:async (month) => {
    calls.push(month);
    return { series:'CUUR0000SA0', source:'https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0',frequency:'monthly',unit:'index (1982-84=100)',seasonallyAdjusted:false,requestedMonth:month,observedMonth:month==='2025-01'?month:null,retrievedAt:'2026-02-15T00:00:00.000Z',status:month==='2025-01'?'available':'missing',value:month==='2025-01'?'324.550':null };
  }});
  let id=0;
  const dataset = 'reference-statistics.cpi-u';
  const call = (name, args) => new Promise(resolve => {
    output.once('data', chunk => resolve(JSON.parse(String(chunk)).result));
    input.write(JSON.stringify({jsonrpc:'2.0', id:++id, method:'tools/call', params:{name, arguments:args}})+'\n');
  });
  const read = (query, extra={}) => call('query_data', {dataset, query, ...extra});
  try {
    const listed = (await call('list_data', {})).structuredContent.items.find(item => item.id === dataset);
    const described = (await call('describe_data', {id:dataset})).structuredContent.series[0];
    assert.deepEqual(described.query, {metric:'statistics.cpi-u'});
    assert.deepEqual(listed.series[0].exampleQuery, described.exampleQuery);
    assert.deepEqual(described.exampleQuery, {metric:'statistics.cpi-u', month:'2025-01'});
    assert.deepEqual(calls, [], 'discovery must not fetch data');
    const result = (await read(described.exampleQuery)).structuredContent;
    assert.equal(result.observation.value,'324.550');
    assert.equal(result.observation.seasonallyAdjusted,false);
    assert.equal(result.observation.frequency,'monthly');
    assert.equal(result.observation.observedMonth,'2025-01');
    assert.equal(result.observation.series,'CUUR0000SA0');
    assert.equal((await read({metric:'statistics.cpi-u',month:'2026-01'})).structuredContent.observation,null);
    assert.equal((await read({metric:'statistics.cpi-u',month:'2026-13'})).structuredContent.error,'INVALID_QUERY');
    assert.equal((await read({metric:'statistics.cpi-u',month:'2026-01',knownBy:'2026-01-31'})).structuredContent.error,'INVALID_ARGUMENTS');
    assert.equal((await read({metric:'statistics.cpi-u',month:'2026-01'},{from:'2025-12-01'})).structuredContent.error,'UNSUPPORTED_QUERY_OPTIONS');
    assert.equal((await read({...described.exampleQuery, fund:query.fund})).structuredContent.error,'INVALID_ARGUMENTS');
    assert.deepEqual(calls,['2025-01','2026-01']);
  } finally { input.end(); output.end(); }
});

test('MCP fund discovery distinguishes a metric definition from an available fixture row', async () => {
  const server = startServer();
  try {
    await server.request(1, 'initialize', { protocolVersion: '2025-03-26' });
    let id = 1;
    const call = async (name, args) =>
      (await server.request(++id, 'tools/call', { name, arguments: args })).result.structuredContent;
    const catalog = await call('list_data', {});
    const sample = await call('describe_data', { id: 'fund-observations.sample' });
    const local = await call('describe_data', { id: 'fund-observations.local' });
    assert.deepEqual(catalog.items[0], sample);
    assert.deepEqual(catalog.items[1], local);
    assert.equal(sample.metricDefinitionVersion, 'fundlix-fund-column-basis@1');
    assert.equal(local.metricDefinitionVersion, sample.metricDefinitionVersion);
    assert.deepEqual(sample.metricDefinitions.map((entry) => entry.metric), sample.metrics);
    const byMetric = Object.fromEntries(sample.metricDefinitions.map((entry) => [entry.metric, entry]));

    assert.equal(byMetric['unit-nav'].availability, 'example-row');
    assert.match(byMetric['unit-nav'].meaning, /Per-share NAV/);
    assert.match(byMetric.close.caution, /not NAV/);
    assert.equal(byMetric['cumulative-nav'].availability, 'no-example-row');
    assert.equal(byMetric['adjusted-nav'].availability, 'no-example-row');
    assert.match(byMetric['cumulative-nav'].caution, /reinvested/);
    assert.match(byMetric['adjusted-nav'].caution, /missing|infer/);
    assert.ok(local.metricDefinitions.every((entry) => entry.availability === 'caller-supplied'));
    for (const { metric, meaning, caution } of local.metricDefinitions) {
      assert.equal(meaning, byMetric[metric].meaning);
      assert.equal(caution, byMetric[metric].caution);
    }
    for (const metric of ['cumulative-nav', 'adjusted-nav']) {
      const result = await call('query_data', { dataset: sample.id, query: { ...query, metric } });
      assert.equal(result.status, 'missing');
      assert.equal(result.observation, null);
    }
    const existingNav = await call('query_data', { dataset: sample.id, query });
    assert.equal(existingNav.observation.value, '1.2345');
    const existingClose = await call('query_data', { dataset: sample.id, query: { ...query, metric: 'close' } });
    assert.equal(existingClose.observation.value, '1.3200');
    assert.equal(existingClose.observation.basis, 'close-unadjusted');
    assert.equal(catalog.items.length, 3);
    assert.equal('metricDefinitions' in catalog.items[2], false);
    const tools = (await server.request(++id, 'tools/list')).result.tools;
    assert.deepEqual(tools.map((tool) => tool.name), ['list_data', 'describe_data', 'query_data']);
    assert.equal(tools.find((tool) => tool.name === 'query_data').annotations.openWorldHint, false);
  } finally {
    server.child.kill();
  }
});
