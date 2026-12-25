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

// These short real timers test the SDK's *local* wait, not a provider's
// cancellation behavior. The synthetic adapter/stream ignores AbortSignal.
async function mustSettle(pending) {
  let timer;
  try {
    return await Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('reference reader did not stop waiting')), 2000);
    })]);
  } finally { clearTimeout(timer); }
}
const turn = () => new Promise(resolve => setImmediate(resolve));
function assertStopped(result, status) {
  assert.equal(result.status, status);
  assert.equal(result.value, null);
  assert.equal(result.retrievedAt, null);
  assert.doesNotMatch(JSON.stringify(result), /private late reason|private cancellation reason/);
}

test('user cancellation stops an ignored fetch before upstream settlement; late bodies and errors are discarded', async () => {
  for (const mode of ['resolve', 'reject']) {
    const controller = new AbortController();
    let finish, fail, calls = 0;
    const pending = readSofr(day, {
      signal: controller.signal,
      fetchImpl: () => { calls++; return new Promise((resolve, reject) => { finish = resolve; fail = reject; }); }
    });
    controller.abort('private cancellation reason');
    assertStopped(await mustSettle(pending), 'cancelled');
    assert.equal(calls, 1);
    let pulled = false, cancelled = false;
    if (mode === 'resolve') {
      finish(new Response(new ReadableStream({
        pull() { pulled = true; },
        cancel() { cancelled = true; return Promise.reject(Error('private late reason')); }
      }, { highWaterMark: 0 })));
    } else fail(Error('private late reason'));
    await turn(); // let the actual late completion reach the cleanup callback
    assert.equal(calls, 1);
    if (mode === 'resolve') {
      assert.equal(pulled, false);
      assert.equal(cancelled, true);
    }
  }
});

test('reference deadline returns timeout even when the transport never settles', async t => {
  const nativeTimeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 20000); // production budget remains unchanged
    return nativeTimeout(10);
  });
  let calls = 0;
  const pending = readSofr(day, {
    fetchImpl: () => { calls++; return new Promise(() => {}); }
  });
  assertStopped(await mustSettle(pending), 'timeout');
  assert.equal(calls, 1);
});

test('reference cancellation and deadline interrupt a stalled response body, including a provider 400', async t => {
  const nativeTimeout = AbortSignal.timeout;
  for (const [mode, http] of [['cancelled', 200], ['timeout', 200], ['timeout', 400]]) {
    const controller = new AbortController();
    let signalSeen, bodyCancelled = false, read = false, calls = 0;
    if (mode === 'timeout') t.mock.method(AbortSignal, 'timeout', () => nativeTimeout(20));
    try {
      const options = {
        signal: controller.signal,
        apiKey: 'synthetic-fixture',
        fetchImpl: async (_url, init) => {
          calls++;
          signalSeen = init.signal;
          return new Response(new ReadableStream({
            pull() {
              read = true;
              if (mode === 'cancelled') setTimeout(() => controller.abort('private cancellation reason'), 1);
              // No further chunk, and the source's own cleanup may never settle.
              return new Promise(() => {});
            },
            cancel() { bodyCancelled = true; return new Promise(() => {}); }
          }, { highWaterMark: 0 }), { status: http });
        }
      };
      const pending = http === 400 ? readUsClose('twelvedata', 'SPY', day, options) : readSofr(day, options);
      assertStopped(await mustSettle(pending), mode);
      assert.ok(signalSeen.aborted);
      assert.equal(read, true);
      assert.equal(bodyCancelled, true);
      assert.equal(calls, 1);
    } finally {
      t.mock.restoreAll();
    }
  }
});
