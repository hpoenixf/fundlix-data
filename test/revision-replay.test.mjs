import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFixture, selectEvidence, verifyReplay } from '../examples/revision-replay/read.mjs';

const { bundle, inputSha256, expected } = readFixture();
const run = (b = bundle) => b.cases.map((c) => selectEvidence(b, c));
test('six hand-authored cutoffs agree with the independent frozen input digest and expected results', () => {
  const got = run();
  verifyReplay(inputSha256, got, expected);
  assert.equal(got.length, 6);
  assert.equal(got[3].status, 'not-independent');
  assert.equal(got[4].status, 'not-comparable');
  assert.equal(got[5].status, 'indeterminate');
});
test('adding a new real candidate revision changes no earlier frozen selection or rejected ID list', () => {
  const b = structuredClone(bundle),
    r = b.observations[1];
  b.observations.push({
    ...r,
    id: 'atlas-v3',
    revision: 'v3',
    sequence: 3,
    value: '1.2900',
    publishedAt: '2030-01-10T09:00:00+08:00',
    availableAt: '2030-01-10T09:10:00+08:00'
  });
  assert.deepEqual(run(b), run());
  const current = selectEvidence(b, { ...b.cases[2], asOf: '2030-01-10T01:10:00Z' });
  assert.deepEqual(current.selected, ['atlas-v3']);
});
test('wrong earlier selection is rejected even if the frozen request IDs/digest still match', () => {
  const wrong = run();
  wrong[1].selected = ['atlas-v2'];
  wrong[1].forbidden = ['atlas-v1'];
  assert.throws(() => verifyReplay(inputSha256, wrong, expected), /selection differs/);
  assert.throws(() => verifyReplay('bad-digest', run(), expected), /input digest/);
});
test('publication and availability are distinct; offsets are instants and naive dates fail closed', () => {
  const q = bundle.cases[1];
  assert.equal(
    selectEvidence(bundle, { ...q, asOf: '2030-01-08T01:09:59Z' }).reason,
    'not-available-by-cutoff'
  );
  assert.deepEqual(selectEvidence(bundle, { ...q, asOf: '2030-01-08T01:10:00Z' }).selected, [
    'atlas-v1'
  ]);
  assert.throws(
    () => selectEvidence(bundle, { ...q, asOf: '2030-01-08T09:10:00' }),
    /explicit offset/
  );
});
test('a newer published revision with unclear availability cannot quietly select the old one', () => {
  const b = structuredClone(bundle);
  b.observations[1].availableAt = null;
  assert.equal(selectEvidence(b, b.cases[2]).reason, 'availability-time-unknown');
  assert.deepEqual(selectEvidence(b, b.cases[1]).selected, ['atlas-v1']);
});
test('independence is about lineage, not a matching numeric value; conflicting versions refuse to tie-break', () => {
  const b = structuredClone(bundle);
  const copy = b.observations.find((r) => r.id === 'beacon-copy-v1');
  copy.lineage = 'beacon-independent-survey';
  assert.deepEqual(selectEvidence(b, b.cases[3]).selected, ['atlas-v1', 'beacon-copy-v1']);
  b.observations.push({ ...b.observations[1], id: 'ambiguous' });
  assert.equal(selectEvidence(b, b.cases[2]).reason, 'ambiguous-revision');
});
