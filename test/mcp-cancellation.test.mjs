import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { setImmediate as turn } from 'node:timers/promises';
import test from 'node:test';
import { startMcpServer } from '../src/mcp-server.mts';

const queries = {
  cpi: { dataset: 'reference-statistics.cpi-u', query: { metric: 'statistics.cpi-u', month: '2025-01' } },
  sofr: { dataset: 'reference-rates.sofr', query: { metric: 'rates.sofr', on: '2025-01-02' } }
};

// These readers deliberately settle late, even after abort, without accessing the network.
function session() {
  const input = new PassThrough(), output = new PassThrough(), frames = [], pending = [], outputErrors = [];
  const delayedRead = (_date, options) => new Promise((resolve, reject) => {
    pending.push({ signal: options?.signal, resolve, reject });
  });
  output.on('data', chunk => frames.push(JSON.parse(String(chunk))));
  output.on('error', error => outputErrors.push(error));
  startMcpServer({ publicSofr: true, publicCpiU: true,
    input, output, readCpiUImpl: delayedRead, readSofrImpl: delayedRead });
  const send = frame => input.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n');
  return {
    pending, frames, outputErrors,
    endInput: () => input.end(),
    closeOutput: mode => mode === 'finish' ? output.end() :
      output.destroy(mode === 'error' ? Error('synthetic output transport failure') : undefined),
    init: protocolVersion => send({ id: 'init', method: 'initialize', params: { protocolVersion } }),
    read: (id, source) => send({ id, method: 'tools/call', params: { name: 'query_data', arguments: queries[source] } }),
    cancel: params => send({ method: 'notifications/cancelled', params }),
    end: () => { input.end(); output.end(); }
  };
}

for (const [protocol, cancelSource, finishSource] of [
  ['2025-03-26', 'cpi', 'sofr'], ['2024-11-05', 'sofr', 'cpi']
]) {
  test(protocol + ': cancelling an in-flight public read affects only that request and session', async () => {
    const a = session(), b = session();
    try {
      for (const s of [a,b]) s.init(protocol);
      a.read(7, cancelSource); a.read('7', finishSource); b.read(7, finishSource);
      a.cancel({requestId: 'init'}); a.cancel({requestId: 99}); a.cancel({requestId: 7, reason: false});
      assert.ok(a.pending[0].signal && !a.pending[0].signal.aborted, 'invalid cancellations do not stop a read');
      a.cancel({requestId: 7, reason: 'user stopped'});
      assert.equal(a.pending[0].signal.aborted, true);
      assert.equal(a.pending[1].signal.aborted, false, 'string and number IDs are distinct');
      assert.equal(b.pending[0].signal.aborted, false, 'another client session is independent');
      a.cancel({requestId: 7});
      if (cancelSource === 'cpi') a.pending[0].resolve({status:'missing'});
      else a.pending[0].reject(Error('delayed read rejected'));
      a.pending[1].resolve({status:'missing'}); b.pending[0].resolve({status:'missing'});
      await turn();
      assert.deepEqual(a.frames.map(x => x.id), ['init','7'], 'no late result/error or notification reply');
      assert.deepEqual(b.frames.map(x => x.id), ['init',7]);
      assert.equal(a.frames[1].result.structuredContent.status, 'missing');
      a.cancel({requestId: '7'});
      assert.equal(a.pending[1].signal.aborted, false, 'completed reads are unaffected');
    } finally { a.end(); b.end(); }
  });
}


for (const mode of ['finish', 'destroy', 'error']) {
  test('MCP output ' + mode + ' aborts only its own session, blocks later dispatch and suppresses late replies', async () => {
    const a = session(), b = session();
    try {
      for (const s of [a,b]) s.init('2025-03-26');
      a.read(7, 'sofr'); a.read('7', 'cpi'); b.read(7, 'sofr');
      assert.equal(a.pending.length, 2);
      assert.equal(b.pending.length, 1);
      a.closeOutput(mode);
      await turn();
      const stopped = a.pending.map(r => r.signal.aborted);
      const otherStopped = b.pending[0].signal.aborted;
      a.read(8, 'cpi'); // no new provider request on a disconnected output
      const afterDisconnect = a.pending.length;
      a.pending[0].resolve({status:'missing'});
      a.pending[1].reject(Error('synthetic late failure'));
      // Complete any unexpected dispatch on the old server without creating a hanging fixture.
      for (const extra of a.pending.slice(2)) extra.resolve({status:'missing'});
      b.pending[0].resolve({status:'missing'});
      await turn();
      assert.deepEqual(stopped, [true, true]);
      assert.equal(otherStopped, false);
      assert.equal(afterDisconnect, 2);
      assert.deepEqual(a.frames.map(x => x.id), ['init']);
      assert.deepEqual(a.outputErrors.map(error => error.message),
        mode === 'error' ? ['synthetic output transport failure'] : []);
      assert.deepEqual(b.frames.map(x => x.id), ['init',7]);
      assert.equal(b.frames[1].result.structuredContent.status, 'missing');
    } finally { a.end(); b.end(); }
  });
}

test('input EOF alone allows an already started MCP read to complete on the still-open output', async () => {
  const a = session();
  try {
    a.init('2025-03-26');
    a.read(9, 'sofr');
    a.endInput();
    await turn();
    assert.equal(a.pending[0].signal.aborted, false);
    a.pending[0].resolve({status:'missing'});
    await turn();
    assert.deepEqual(a.frames.map(x => x.id), ['init',9]);
    assert.equal(a.frames[1].result.structuredContent.status, 'missing');
    assert.deepEqual(a.outputErrors, []);
  } finally { a.end(); }
});
