import test from 'node:test';
import assert from 'node:assert/strict';
import { readSofr, readUsClose } from '../src/index.mts';

const day = '2025-01-02';
const noData = { status: 'error', code: 400, message: 'No data is available for this date' };

for (const status of [200, 403, 429]) {
  test('a cancelled reference read ignores late HTTP ' + status + ' and disposes the body', async () => {
    const controller = new AbortController();
    let finish;
    let bodyCancelled = false;
    let bodyRead = false;
    const response = new Response(new ReadableStream({
      pull(stream) {
        bodyRead = true;
        stream.enqueue(new TextEncoder().encode(JSON.stringify({
          refRates: [{ type: 'SOFR', effectiveDate: day, percentRate: 4.25 }]
        })));
        stream.close();
      },
      cancel() { bodyCancelled = true; }
    }, { highWaterMark: 0 }), { status });
    const pending = readSofr(day, {
      signal: controller.signal,
      fetchImpl: async (_url, init) => {
        assert.equal(init.signal.aborted, false);
        return new Promise(resolve => { finish = resolve; });
      }
    });
    controller.abort('private cancellation reason');
    finish(response);
    const result = await pending;
    assert.equal(result.status, 'cancelled', 'late status ' + status);
    assert.equal(result.value, null);
    assert.equal(result.retrievedAt, null);
    assert.equal(bodyRead, false);
    assert.equal(bodyCancelled, true);
    assert.doesNotMatch(JSON.stringify(result), /private cancellation reason/);
  });
}

test('cancellation while reading a provider 400 body is not a historical missing observation', async () => {
  const controller = new AbortController();
  const result = await readUsClose('twelvedata', 'SPY', day, {
    apiKey: 'synthetic-fixture',
    signal: controller.signal,
    fetchImpl: async () => new Response(new ReadableStream({
      pull(stream) {
        controller.abort('private cancellation reason');
        stream.enqueue(new TextEncoder().encode(JSON.stringify(noData)));
        stream.close();
      }
    }, { highWaterMark: 0 }), { status: 400 })
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(result.value, null);
  assert.equal(result.retrievedAt, null);
  assert.doesNotMatch(JSON.stringify(result), /private cancellation reason/);
  const ordinary = await readUsClose('twelvedata', 'SPY', day, {
    apiKey: 'synthetic-fixture',
    fetchImpl: async () => Response.json(noData, { status: 400 })
  });
  assert.equal(ordinary.status, 'missing');
  assert.ok(ordinary.retrievedAt);
});

for (const mode of ['range', 'redirect']) {
  for (const status of [200, 400]) {
    test('reference HTTP ' + mode + ' ' + status + ' is not evidence', async () => {
      let pulled = false;
      let cancelled = false;
      const payload = status === 200
        ? { refRates: [{ type: 'SOFR', effectiveDate: day, percentRate: 4.25 }] }
        : noData;
      const response = new Response(new ReadableStream({
        pull(stream) {
          pulled = true;
          stream.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
          stream.close();
        },
        cancel() { cancelled = true; }
      }, { highWaterMark: 0 }), {
        status,
        headers: mode === 'range' ? { 'Content-Range': 'bytes 0-9/1000' } : {}
      });
      if (mode === 'redirect') Object.defineProperty(response, 'redirected', { value: true });
      const options = { fetchImpl: async () => response };
      const result = status === 200
        ? await readSofr(day, options)
        : await readUsClose('twelvedata', 'SPY', day, { ...options, apiKey: 'synthetic-fixture' });
      assert.equal(result.status, 'invalid-response');
      assert.equal(result.value, null);
      assert.equal(result.retrievedAt, null);
      assert.equal(pulled, false);
      assert.equal(cancelled, true);
    });
  }
}
