import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEuroReferenceRate as check } from '../src/index.mts';

const date = '2026-01-05';
const ecb =
  'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_CONF\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-01-05,1.2345,A,F';
const bank = '\uFEFF"";BBEX3.D.USD.EUR.BB.AC.000;FLAGS\r\n2026-01-05;1,2345;';
const fake = (a, b) => async (url, opts) => {
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.credentials, 'omit');
  assert.equal(opts.method, 'GET');
  const body = url.startsWith('https://data-api.ecb.europa.eu/') ? a : b;
  return typeof body === 'string' ? new Response(body) : body;
};
test('the same dated ECB reference rate agrees at published precision or retains both values', async () => {
  const a = await check(date, fake(ecb, bank));
  assert.equal(a.status, 'match');
  assert.deepEqual(
    a.sources.map((s) => s.value),
    ['1.2345', '1.2345']
  );
  const b = await check(date, fake(ecb, bank.replace('2345', '2346')));
  assert.equal(b.status, 'conflict');
  assert.deepEqual(
    b.sources.map((s) => s.value),
    ['1.2345', '1.2346']
  );
});
test('wrong day, series, duplicate rows, missing, oversized or throttled sources cannot corroborate', async () => {
  for (const source of [
    bank.replace('01-05', '01-04'),
    bank.replace('USD', 'GBP'),
    bank + '\n2026-01-05;1,2345;',
    bank + ' '.repeat(33000),
    '',
    new Response(null, { status: 429 })
  ]) {
    const x = await check(date, fake(ecb, source));
    assert.equal(x.status, 'incomplete');
    assert.equal(x.sources[1].value, null);
  }
  assert.equal((await check(date, fake(ecb.replace('SP00', 'SP01'), bank))).status, 'incomplete');
  await assert.rejects(check('2026-02-30', fake(ecb, bank)), /INVALID_DATE/);
});

test('a late ECB or Bundesbank channel cannot corroborate a fixing after its deadline', async (t) => {
  const deadlines = [new AbortController(), new AbortController()];
  let created = 0;
  t.mock.method(AbortSignal, 'timeout', () => deadlines[created++].signal);
  let consumed = false, disposed = false;
  const x = await check(date, async (url) => {
    if (!url.startsWith('https://data-api.ecb.europa.eu/')) return new Response(bank);
    deadlines[0].abort();
    return new Response(new ReadableStream({
      pull(stream) {
        consumed = true;
        stream.enqueue(new TextEncoder().encode(ecb));
        stream.close();
      },
      cancel() { disposed = true; }
    }, { highWaterMark: 0 }));
  });
  assert.equal(x.status, 'incomplete');
  assert.equal(x.sources[0].status, 'unavailable');
  assert.equal(x.sources[0].value, null);
  assert.equal(x.sources[1].value, '1.2345');
  assert.equal(consumed, false);
  assert.equal(disposed, true);
});

test('a second FX channel finishing its body after deadline cannot produce a match', async (t) => {
  const deadlines = [new AbortController(), new AbortController()];
  let created = 0;
  t.mock.method(AbortSignal, 'timeout', () => deadlines[created++].signal);
  const x = await check(date, async (url) => {
    if (url.startsWith('https://data-api.ecb.europa.eu/')) return new Response(ecb);
    return new Response(new ReadableStream({
      pull(stream) {
        deadlines[1].abort();
        stream.enqueue(new TextEncoder().encode(bank));
        stream.close();
      }
    }, { highWaterMark: 0 }));
  });
  assert.equal(x.status, 'incomplete');
  assert.equal(x.sources[1].status, 'unavailable');
  assert.equal(x.sources[1].observedOn, null);
  assert.equal(x.sources[0].value, '1.2345');
});

for (const mode of ['range', 'redirect']) {
  for (const channel of [0, 1]) {
    test('partial or redirected FX channel ' + channel + ' cannot corroborate: ' + mode, async () => {
      let consumed = false, disposed = false;
      const malformed = new Response(new ReadableStream({
        pull(stream) {
          consumed = true;
          stream.enqueue(new TextEncoder().encode(channel === 0 ? ecb : bank));
          stream.close();
        },
        cancel() { disposed = true; }
      }, { highWaterMark: 0 }), {
        headers: mode === 'range' ? { 'Content-Range': 'bytes 0-10/1000' } : {}
      });
      if (mode === 'redirect') Object.defineProperty(malformed, 'redirected', { value: true });
      const result = await check(date, channel === 0 ? fake(malformed, bank) : fake(ecb, malformed));
      assert.equal(result.status, 'incomplete');
      assert.equal(result.sources[channel].status, 'unavailable');
      assert.equal(result.sources[channel].value, null);
      assert.equal(result.sources[channel].observedOn, null);
      assert.equal(result.sources[1 - channel].value, '1.2345');
      assert.equal(consumed, false);
      assert.equal(disposed, true);
    });
  }
}
