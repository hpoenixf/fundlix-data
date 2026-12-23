import assert from 'node:assert/strict';
import test from 'node:test';
import { FundDataError, readMarketCalendar, readNavDisclosures } from '../src/index.mts';

const day = '2026-01-05';
const valuationDay = '2026-01-02';
const cutoff = '2026-01-04T16:00:00Z';
const time = day + 'T00:00:00+08:00';
const late = day + 'T00:00:01+08:00';
const meta = {
  source: 'synthetic-exchange-notice',
  revision: 'r1',
  disclosedOn: day,
  retrievedAt: '2026-01-06T00:00:00Z'
};
const fund = { market: 'CN-OTC', code: '000001', shareClass: 'A' };
const calendarQuery = { market: 'SSE', from: day, through: day, knownAt: cutoff };
const navQuery = { fund, from: valuationDay, through: valuationDay, knownAt: cutoff };
const session = {
  ...meta, market: 'SSE', timeZone: 'Asia/Shanghai', day, from: day, through: day,
  status: 'open', closeLocal: '15:00', announcedAt: time
};
const disclosure = { ...meta, fund, valuationDay, rule: null, publishedAt: time };

const marker = 'synthetic-input-not-in-error';
const notText = [
  undefined, 123, false, [], new Date(time), {
    get slice() { throw new Error(marker); }
  }
];

function rejectField(action, field) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof FundDataError);
    assert.equal(error.code, 'FUND_DATA_INVALID_CONTRACT');
    assert.equal(error.message, 'FUND_DATA_INVALID_CONTRACT');
    assert.equal(error.field, field);
    assert.doesNotMatch(error.stack + JSON.stringify(error), /synthetic-input-not-in-error/);
    return true;
  });
}

test('both cutoffs reject non-string timestamps and impossible Gregorian dates with knownAt', () => {
  for (const knownAt of [...notText, null, '2026-02-30T00:00:00Z', marker]) {
    rejectField(() => readMarketCalendar({ ...calendarQuery, knownAt }, []), 'knownAt');
    rejectField(() => readNavDisclosures({ ...navQuery, knownAt }, []), 'knownAt');
  }
});

test('calendar validates announcedAt before any slicing and preserves local disclosure-day matching', () => {
  for (const announcedAt of [...notText, null, day + 'T24:00:00+08:00', '2026-01-04T23:00:00+08:00']) {
    rejectField(() => readMarketCalendar(calendarQuery, [{ ...session, announcedAt }]), 'announcedAt');
  }
});

test('NAV validates non-null publishedAt before any slicing with a fixed field', () => {
  for (const publishedAt of [...notText, day + 'T00:00:60+08:00', '2026-01-04T23:00:00+08:00']) {
    rejectField(() => readNavDisclosures(navQuery, [{ ...disclosure, publishedAt }]), 'publishedAt');
  }
});

test('+08:00 cutoffs include the exact instant across UTC midnight but exclude one second later', () => {
  const laterSession = { ...session, revision: 'r2', announcedAt: late };
  assert.deepEqual(readMarketCalendar(calendarQuery, [session, laterSession]), [
    { day, session, status: 'open', history: [session] }
  ]);
  assert.deepEqual(readMarketCalendar(calendarQuery, [laterSession]), [
    { day, session: null, status: 'unknown', history: [] }
  ]);
  assert.deepEqual(readNavDisclosures(navQuery, [disclosure, { ...disclosure, publishedAt: late }]), [
    { day: valuationDay, records: [disclosure] }
  ]);
});

test('NAV null remains undisclosed and valid rows for a different fund share class stay excluded', () => {
  const unknown = { ...disclosure, publishedAt: null };
  const otherClass = { ...disclosure, fund: { ...fund, shareClass: 'C' } };
  assert.deepEqual(readNavDisclosures(navQuery, [unknown, otherClass]), [
    { day: valuationDay, records: [] }
  ]);
  assert.deepEqual(readNavDisclosures(navQuery, [unknown, otherClass, disclosure]), [
    { day: valuationDay, records: [disclosure] }
  ]);
});

test('calendar and NAV require the same known, bounded offsets at all cutoff inputs', () => {
  for (const offset of ['+23:59', '-23:59', '+14:01', '-14:01', '-00:00']) {
    const invalid = day + 'T00:00:00' + offset;
    rejectField(() => readMarketCalendar({ ...calendarQuery, knownAt: invalid }, []), 'knownAt');
    rejectField(() => readNavDisclosures({ ...navQuery, knownAt: invalid }, []), 'knownAt');
    rejectField(
      () => readMarketCalendar(calendarQuery, [{ ...session, announcedAt: invalid }]),
      'announcedAt'
    );
    rejectField(
      () => readNavDisclosures(navQuery, [{ ...disclosure, publishedAt: invalid }]),
      'publishedAt'
    );
  }
});

test('an impossible offset cannot make a later release appear available at the cutoff', () => {
  const before = '2026-01-04T09:59:00Z';
  const valid = day + 'T00:00:00+14:00';
  const impossible = day + 'T00:00:00+14:01';
  const cq = { ...calendarQuery, knownAt: before };
  const nq = { ...navQuery, knownAt: before };
  assert.equal(readMarketCalendar(cq, [{ ...session, announcedAt: valid }])[0].status, 'unknown');
  assert.deepEqual(readNavDisclosures(nq, [{ ...disclosure, publishedAt: valid }])[0].records, []);
  rejectField(
    () => readMarketCalendar(cq, [{ ...session, announcedAt: impossible }]),
    'announcedAt'
  );
  rejectField(
    () => readNavDisclosures(nq, [{ ...disclosure, publishedAt: impossible }]),
    'publishedAt'
  );
});

test('explicit UTC and permitted signed boundary offsets retain exact-cutoff eligibility', () => {
  for (const offset of ['Z', '+00:00', '+14:00', '-14:00']) {
    const publishedAt = day + 'T00:00:00' + offset;
    const equivalentUtc = new Date(publishedAt).toISOString();
    const item = { ...session, announcedAt: publishedAt };
    const document = { ...disclosure, publishedAt };
    for (const knownAt of [publishedAt, equivalentUtc]) {
      assert.equal(
        readMarketCalendar({ ...calendarQuery, knownAt }, [item])[0].status,
        'open'
      );
      assert.deepEqual(
        readNavDisclosures({ ...navQuery, knownAt }, [document])[0].records,
        [document]
      );
    }
  }
});

test('calendar rejects a claimed retrieval before the same document was announced', () => {
  const impossible = { ...session, retrievedAt: '2026-01-04T15:59:59.999Z' };
  for (const knownAt of [cutoff, '2026-01-04T15:59:59Z']) {
    rejectField(
      () => readMarketCalendar({ ...calendarQuery, knownAt }, [impossible]),
      'announcedAt'
    );
  }
});

test('NAV rejects a claimed retrieval before the disclosure was published', () => {
  const impossible = { ...disclosure, retrievedAt: '2026-01-04T15:59:59.999Z' };
  for (const knownAt of [cutoff, '2026-01-04T15:59:59Z']) {
    rejectField(
      () => readNavDisclosures({ ...navQuery, knownAt }, [impossible]),
      'publishedAt'
    );
  }
});

test('retrieval may coincide with publication or follow the historical cutoff', () => {
  for (const retrievedAt of [cutoff, '2026-01-05T12:00:00Z']) {
    const item = { ...session, retrievedAt };
    const document = { ...disclosure, retrievedAt };
    assert.equal(readMarketCalendar(calendarQuery, [item])[0].status, 'open');
    assert.deepEqual(readNavDisclosures(navQuery, [document])[0].records, [document]);
  }
  assert.deepEqual(readNavDisclosures(navQuery, [{
    ...disclosure, publishedAt: null, retrievedAt: '2026-01-04T15:59:59.999Z'
  }])[0].records, []);
});
