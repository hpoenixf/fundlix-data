import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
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
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => (output += chunk));
  const errors = [];
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => errors.push(chunk));
  return {
    child,
    get output() {
      return output;
    },
    send(line) {
      child.stdin.write(line + '\n');
    },
    async request(id, method, params = {}) {
      const marker = `"id":${JSON.stringify(id)}`;
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      for (let i = 0; i < 100; i++) {
        const lines = output.split('\n');
        const line = lines.find((item) => item.includes(marker));
        if (line) return JSON.parse(line);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error(`No MCP reply. stderr=${errors.join('')}`);
    },
    errors
  };
}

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
    assert.ok(!initialized.result.instructions.includes('SOFR'));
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
      ['fund-observations.local']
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
      query: { metric: 'rates.sofr' }
    });
    const result = await request(3, 'tools/call', {
      name: 'query_data',
      arguments: {
        dataset: 'reference-rates.sofr',
        query: { metric: 'rates.sofr', on: '2028-03-01', knownBy: null }
      }
    });
    const row = result.result.structuredContent;
    assert.equal(calledOn, '2028-03-01');
    assert.equal(row.status, 'available');
    assert.equal(row.observation.value, '4.58');
    assert.equal(row.observation.observedOn, '2028-03-01');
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
