import test from 'node:test';
import assert from 'node:assert/strict';
import { readBankOfCanadaUsdCad as read } from '../src/index.mts';

const date = '2025-10-01';
const response = (obj) =>
  new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } });
test('single fixed, credential-free read preserves exact date, direction, source and decimal string', async () => {
  const calls = [];
  const result = await read(date, async (url, options) => {
    calls.push({ url, options });
    return response({ observations: [{ d: date, FXUSDCAD: { v: '1.2300' } }] });
  });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?start_date=2025-10-01&end_date=2025-10-01'
  );
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.redirect, 'error');
  assert.deepEqual(calls[0].options.headers, { Accept: 'application/json' });
  assert.equal(result.status, 'available');
  assert.equal(result.value, '1.2300');
  assert.equal(result.unit, 'CAD per 1 USD');
  assert.equal(result.baseCurrency, 'USD');
  assert.equal(result.quoteCurrency, 'CAD');
  assert.equal(result.requestedOn, date);
  assert.equal(result.source.series, 'FXUSDCAD');
  assert.equal(result.source.terms, 'https://www.bankofcanada.ca/terms/');
  assert.ok(Number.isFinite(Date.parse(result.retrievedAt)));
  assert.equal(result.observedOn, date);
  assert.equal(result.source.publisher, 'Bank of Canada');
});
test('never substitutes a previous rate or accepts malformed, duplicate, wrong-series, or truncated inputs', async () => {
  const row = { d: date, FXUSDCAD: { v: '1.2300' } };
  const missing = await read(date, async () => response({ observations: [] }));
  assert.equal(missing.status, 'not-reported');
  assert.equal(missing.observedOn, null);
  assert.equal(missing.value, null);
  assert.ok(Number.isFinite(Date.parse(missing.retrievedAt)), 'read succeeded but no exact-day observation');
  for (const x of [
    { observations: [{ ...row, d: '2025-09-30' }] },
    { observations: [row, row] },
    { observations: [{ d: date, FXCADUSD: { v: '1.2300' } }] },
    { observations: [{ ...row, FXUSDCAD: { v: '0' } }] },
    {},
    { observations: [row], padding: 'a'.repeat(40_000) }
  ]) {
    const result = await read(date, async () => response(x));
    assert.equal(result.status, 'unavailable');
    assert.equal(result.value, null);
  }
  for (const [transport, status] of [
    [() => new Response(null, { status: 429 }), 'rate-limited'],
    [() => new Response(null, { status: 503 }), 'unavailable'],
    [() => { throw new Error('offline fixture'); }, 'unavailable']
  ]) {
    let calls = 0;
    const failed = await read(date, async () => { calls++; return transport(); });
    assert.equal(calls, 1, 'failed read is not retried');
    assert.equal(failed.status, status);
    assert.deepEqual([failed.value, failed.observedOn, failed.retrievedAt], [null, null, null]);
  }
  await assert.rejects(
    read('2025-02-30', async () => {
      throw Error('unreachable');
    }),
    /FUND_DATA_INVALID_DATE/
  );
});

test('zero-year dates are not valid observation requests and never dispatch', async () => {
  let calls = 0;
  await assert.rejects(read('0000-01-01', async () => {
    calls++;
    throw Error('unreachable');
  }), /FUND_DATA_INVALID_DATE/);
  assert.equal(calls, 0);
});

test('a late Bank of Canada response cannot become an available rate or provider outcome after its deadline', async (t) => {
  const row = { d: date, FXUSDCAD: { v: '1.2300' } };
  for (const status of [200, 429]) {
    const deadline = new AbortController();
    const timer = t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
    let consumed = false, disposed = false;
    const result = await read(date, async (_url, init) => {
      assert.equal(init.signal.aborted, false);
      deadline.abort();
      return new Response(new ReadableStream({
        pull(stream) {
          consumed = true;
          stream.enqueue(new TextEncoder().encode(JSON.stringify({ observations: [row] })));
          stream.close();
        },
        cancel() { disposed = true; }
      }, { highWaterMark: 0 }), { status, headers: { 'content-type': 'application/json' } });
    });
    timer.mock.restore();
    assert.equal(result.status, 'unavailable');
    assert.equal(result.value, null);
    assert.equal(result.retrievedAt, null);
    assert.equal(consumed, false);
    assert.equal(disposed, true);
  }
});

test('a Bank of Canada body finishing after the deadline cannot be published as observed', async (t) => {
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  const result = await read(date, async () => new Response(new ReadableStream({
    pull(stream) {
      deadline.abort();
      stream.enqueue(new TextEncoder().encode(JSON.stringify({ observations: [
        { d: date, FXUSDCAD: { v: '1.2300' } }
      ] })));
      stream.close();
    }
  }, { highWaterMark: 0 }), { headers: { 'content-type': 'application/json' } }));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.observedOn, null);
  assert.equal(result.retrievedAt, null);
});

for (const mode of ['range', 'redirect']) {
  test('Bank of Canada ' + mode + ' response is not an available rate', async () => {
    let consumed = false, disposed = false;
    const malformed = new Response(new ReadableStream({
      pull(stream) {
        consumed = true;
        stream.enqueue(new TextEncoder().encode(JSON.stringify({ observations: [
          { d: date, FXUSDCAD: { v: '1.2300' } }
        ] })));
        stream.close();
      },
      cancel() { disposed = true; }
    }, { highWaterMark: 0 }), { headers: {
      'content-type': 'application/json',
      ...(mode === 'range' ? { 'Content-Range': 'bytes 0-10/1000' } : {})
    } });
    if (mode === 'redirect') Object.defineProperty(malformed, 'redirected', { value: true });
    const result = await read(date, async () => malformed);
    assert.equal(result.status, 'unavailable');
    assert.equal(result.value, null);
    assert.equal(result.retrievedAt, null);
    assert.equal(consumed, false);
    assert.equal(disposed, true);
  });
}
