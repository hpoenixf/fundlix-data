import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readHiThinkAdjustedCloses as read,
  readHiThinkNavMonth,
  readHiThinkHoldings
} from '../src/index.mts';
import { readItems } from '../src/hithink-http.mts';

const options = {
  thscode: '510300.SH',
  from: '2025-01-06',
  through: '2025-01-08',
  apiKey: 'synthetic'
};
const date_ms = Date.parse('2025-01-06T00:00:00+08:00');
const row = { date_ms, close_price: 2.123 };
const data = { thscode: options.thscode, interval: '1d', adjust: null, item: [row] };
const reply = (body) => Response.json({ code: 0, data: body });

test('adjust:null is forward adjusted, with gaps and unknown currency preserved', async () => {
  let request;
  const result = await read({
    ...options,
    fetchImpl: async (url) => {
      request = url;
      return reply({
        ...data,
        item: [{ date_ms: date_ms + 2 * 86400000, close_price: null }, row]
      });
    }
  });
  assert.equal(request.pathname, '/api/fund/market/historical');
  assert.equal(request.searchParams.get('start'), String(date_ms));
  assert.equal(request.searchParams.get('end'), String(date_ms + 2 * 86400000));
  assert.equal(result.basis, 'close-forward-adjusted');
  assert.equal(result.unadjustedComparison, 'incomparable');
  assert.equal(result.currency, null);
  assert.deepEqual(result.observations, [
    { observedOn: options.from, value: '2.123' },
    { observedOn: options.through, value: null }
  ]);
  assert.equal(
    (await read({ ...options, fetchImpl: async () => reply({ ...data, item: [] }) })).status,
    'missing'
  );
  for (const change of [
    { thscode: '510300.SZ' },
    { adjust: 'raw' },
    { interval: '5m' },
    { item: [row, row] },
    { item: [{ date_ms, unit_nav: 1 }] },
    { item: [{ ...row, date_ms: 1 }] }
  ]) {
    assert.equal(
      (await read({ ...options, fetchImpl: async () => reply({ ...data, ...change }) })).status,
      'invalid-response'
    );
  }
  await assert.rejects(read({ ...options, through: '2025-02-06' }), /INVALID_RANGE/);
  await assert.rejects(read({ ...options, thscode: '510300.OF' }), /INVALID_CONTRACT/);
});

test('daily numeric row without finality evidence is withheld throughout the Shanghai day', async () => {
  const readAt = (utc, rows, through = options.through) =>
    read({ ...options, through, now: () => new Date(utc), fetchImpl: async () => reply({ ...data, item: rows }) });
  for (const utc of ['2025-01-06T01:00:00Z', '2025-01-06T09:30:00Z', '2025-01-06T15:59:59.999Z']) {
    const result = await readAt(utc, [row]);
    assert.equal(result.status, 'missing');
    assert.deepEqual(result.observations, [{ observedOn: options.from, value: null, reason: 'same-day-finality-unconfirmed' }]);
  }
  const nextMidnight = '2025-01-06T16:00:00.000Z';
  const mixed = await readAt(nextMidnight, [row, { ...row, date_ms: date_ms + 86400000 }]);
  assert.equal(mixed.status, 'available');
  assert.deepEqual(mixed.observations, [
    { observedOn: options.from, value: '2.123' },
    { observedOn: '2025-01-07', value: null, reason: 'same-day-finality-unconfirmed' }
  ]);
  assert.equal(mixed.requestedAt, nextMidnight);
  assert.equal(mixed.retrievedAt, nextMidnight);
  // Invalid input still fails validation; an absent bar is never a fabricated session.
  assert.equal((await readAt(nextMidnight, [{ ...row, date_ms: date_ms + 86400000, close_price: -1 }])).status, 'invalid-response');
  assert.equal((await readAt(nextMidnight, [{ ...row, date_ms: date_ms + 2 * 86400000 }])).status, 'invalid-response');
  const weekend = await readAt('2025-01-11T10:00:00Z', [], '2025-01-11');
  assert.equal(weekend.status, 'missing');
  assert.deepEqual(weekend.observations, []);
});

test('an overnight request does not retroactively finalize a daily close', async () => {
  const before = '2025-01-06T15:59:59.999Z';
  const after = '2025-01-06T16:00:00.000Z';
  let utc = before;
  const result = await read({
    ...options,
    now: () => new Date(utc),
    fetchImpl: async () => { utc = after; return reply(data); }
  });
  assert.equal(result.requestedAt, before);
  assert.equal(result.retrievedAt, after);
  assert.equal(result.status, 'missing');
  assert.deepEqual(result.observations, [{ observedOn: options.from, value: null, reason: 'same-day-finality-unconfirmed' }]);
});

test('only approved GET paths can receive a key and conflicting envelope identities fail closed', async () => {
  let calls = 0;
  const transport = {
    apiKey: 'synthetic',
    fetchImpl: async () => {
      calls++;
      return reply(data);
    }
  };
  for (const path of [
    'https://fuyao.aicubes.cn/api/meta/tickers/search',
    'https://other.invalid/api/fund/performance/nav'
  ]) {
    assert.equal((await readItems(new URL(path), transport)).status, 'forbidden');
  }
  assert.equal(calls, 0);
  const args = { ...transport, thscode: '999999.SYN' };
  assert.equal((await readHiThinkHoldings(args)).status, 'invalid-response');
  assert.equal(
    (
      await readHiThinkNavMonth({
        ...args,
        currency: 'CNY',
        fund: { market: 'CN-OTC', code: '999999', shareClass: 'A' }
      })
    ).status,
    'invalid-response'
  );
  assert.equal(calls, 2);
});

for (const mode of ['range', 'redirect', 'cancelled', 'ordinary']) {
  test('HiThink transport ' + mode + ' response is classified before body read when needed', async () => {
    const controller = new AbortController();
    let pulled = false;
    let cancelled = false;
    const response = new Response(new ReadableStream({
      pull(stream) {
        pulled = true;
        stream.enqueue(new TextEncoder().encode(JSON.stringify({ code: 0, data })));
        stream.close();
      },
      cancel() { cancelled = true; }
    }, { highWaterMark: 0 }), {
      status: 200,
      headers: mode === 'range' ? { 'Content-Range': 'bytes 0-10/1000' } : {}
    });
    if (mode === 'redirect') Object.defineProperty(response, 'redirected', { value: true });
    const result = await read({
      ...options,
      signal: controller.signal,
      fetchImpl: async () => {
        if (mode === 'cancelled') controller.abort();
        return response;
      }
    });
    if (mode === 'ordinary') {
      assert.equal(result.status, 'available');
      assert.equal(pulled, true);
    } else {
      assert.equal(result.status, mode === 'cancelled' ? 'cancelled' : 'invalid-response');
      assert.equal(pulled, false);
      assert.equal(cancelled, true);
    }
  });
}

async function mustSettle(pending) {
  let timer;
  try {
    return await Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('HiThink reader did not stop waiting')), 2000);
    })]);
  } finally { clearTimeout(timer); }
}
const turn = () => new Promise(resolve => setImmediate(resolve));
function assertStopped(result, status) {
  assert.equal(result.status, status);
  assert.equal(result.observations, null);
  assert.doesNotMatch(JSON.stringify(result), /private late reason|private cancellation reason/);
}

test('cancelling two ignored HiThink fetches frees only their local slots and discards late settlement', async () => {
  const controllers = [new AbortController(), new AbortController()];
  const waits = [];
  let calls = 0, normalCalls = 0;
  const pending = controllers.map((controller) =>
    read({
      ...options, signal: controller.signal, retryRateLimit: true,
      fetchImpl: (_url, init) => {
        calls++;
        assert.equal(init.signal.aborted, false);
        return new Promise((resolve, reject) => waits.push({ resolve, reject }));
      }
    })
  );
  const normal = () => read({
    ...options, fetchImpl: async () => { normalCalls++; return reply(data); }
  });
  let pulled = false, cancelled = false;
  try {
    assert.equal(calls, 2);
    assert.equal((await normal()).status, 'busy');
    assert.equal(normalCalls, 0);
    for (const controller of controllers) controller.abort('private cancellation reason');
    for (const result of await mustSettle(Promise.all(pending))) assertStopped(result, 'cancelled');
    assert.equal((await normal()).status, 'available');
    assert.equal(normalCalls, 1);
    // Even the exact vendor quota-retry response must not trigger a new read
    // when its originating local request has already finished.
    waits[0].resolve(new Response(new ReadableStream({
      pull(stream) {
        pulled = true;
        stream.enqueue(new TextEncoder().encode(JSON.stringify({ code: 4001, message: 'rate_limited' })));
        stream.close();
      },
      cancel() { cancelled = true; return Promise.reject(Error('private late reason')); }
    }, { highWaterMark: 0 }), { status: 429 }));
    waits[1].reject(Error('private late reason'));
    await turn();
    assert.equal(pulled, false);
    assert.equal(cancelled, true);
    assert.equal(calls, 2);
  } finally {
    for (const controller of controllers) controller.abort();
    for (const wait of waits) wait.resolve(reply(data));
    await Promise.allSettled(pending);
  }
});

test('HiThink keeps the eight-second deadline when a fetch ignores its signal', async t => {
  const nativeTimeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 8000);
    return nativeTimeout(10);
  });
  let calls = 0, finish, signalSeen;
  const pending = read({
    ...options, retryRateLimit: true,
    fetchImpl: (_url, init) => {
      calls++;
      signalSeen = init.signal;
      return new Promise(resolve => { finish = resolve; });
    }
  });
  try {
    assertStopped(await mustSettle(pending), 'timeout');
    assert.equal(signalSeen.aborted, true);
    assert.equal(calls, 1);
    t.mock.restoreAll();
    assert.equal((await read({ ...options, fetchImpl: async () => reply(data) })).status, 'available');
  } finally {
    finish?.(reply(data));
    await pending;
    t.mock.restoreAll();
  }
});

for (const mode of ['cancelled', 'timeout']) {
  test('HiThink ' + mode + ' interrupts a stalled body without waiting for remote cleanup', async t => {
    const controller = new AbortController(), nativeTimeout = AbortSignal.timeout;
    if (mode === 'timeout') t.mock.method(AbortSignal, 'timeout', (ms) => {
      assert.equal(ms, 8000);
      return nativeTimeout(20);
    });
    let pulled, releasePull, releaseCancel, streamController, signalSeen;
    let bodyCancelled = false, calls = 0;
    const bodyStarted = new Promise(resolve => { pulled = resolve; });
    const pending = read({
      ...options, retryRateLimit: true, signal: controller.signal,
      fetchImpl: async (_url, init) => {
        calls++;
        signalSeen = init.signal;
        return new Response(new ReadableStream({
          pull(stream) {
            streamController = stream;
            pulled();
            return new Promise(resolve => { releasePull = resolve; });
          },
          cancel() {
            bodyCancelled = true;
            return new Promise(resolve => { releaseCancel = resolve; });
          }
        }, { highWaterMark: 0 }));
      }
    });
    try {
      await mustSettle(bodyStarted);
      if (mode === 'cancelled') controller.abort('private cancellation reason');
      assertStopped(await mustSettle(pending), mode);
      assert.equal(signalSeen.aborted, true);
      assert.equal(bodyCancelled, true);
      assert.equal(calls, 1);
      t.mock.restoreAll();
      assert.equal((await read({ ...options, fetchImpl: async () => reply(data) })).status, 'available');
    } finally {
      controller.abort();
      if (!bodyCancelled) {
        try { streamController?.close(); } catch {}
      }
      releasePull?.();
      releaseCancel?.();
      await pending;
      t.mock.restoreAll();
    }
  });
}
