import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// The shipped CLI/SDK reader is not an MCP dataset.
const dataset = 'reference-fx.usd-cad';
for (const [entry, prefix, invalidExit] of [
  ['mcp-cli.mts', [], 2],
  ['cli.mts', ['--mcp-server'], 1]
]) {
  test(entry + ': the standalone FX reader is not exposed by MCP', () => {
    const file = fileURLToPath(new URL('../src/' + entry, import.meta.url));
    const run = (flags, input = '') => spawnSync(process.execPath, [file, ...prefix, ...flags], {
      encoding: 'utf8', timeout: 5000, input
    });
    assert.equal(run(['--public-boc-fx']).status, invalidExit);
    const query = { metric: 'fx.usd-cad', on: '2025-10-01' };
    const requests = [
      ['list_data', {}], ['describe_data', { id: dataset }], ['query_data', { dataset, query }]
    ].map(([name, args], id) => JSON.stringify({
      jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args }
    })).join('\n') + '\n';
    const result = run(['--public-sofr', '--public-cpi-u'], requests);
    assert.equal(result.status, 0, result.stderr);
    const frames = new Map(result.stdout.trim().split('\n').map((line) => {
      const { id, result } = JSON.parse(line);
      return [id, result.structuredContent];
    }));
    assert.equal(frames.get(0).items.some((entry) => entry.id === dataset), false);
    assert.equal(frames.get(1).error, 'UNKNOWN_DATASET');
    assert.equal(frames.get(2).error, 'UNKNOWN_DATASET');
  });
}
