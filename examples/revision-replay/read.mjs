// Standalone, offline educational reader. It selects evidence, never scores an answer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const instant = (value) => {
  if (
    typeof value !== 'string' ||
    !/T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new Error('expected a timestamp with an explicit offset');
  return Date.parse(value);
};

function lookup(rows, cutoff) {
  const published = rows.filter((row) => instant(row.publishedAt) <= cutoff);
  const visible = published.filter(
    (row) => row.availableAt !== null && instant(row.availableAt) <= cutoff
  );
  const ordered = [...visible].sort((a, b) => b.sequence - a.sequence);
  const head = ordered[0];
  // An already published newer revision with unknown availability could change the selection.
  if (published.some((r) => r.availableAt === null && (!head || r.sequence >= head.sequence)))
    return { status: 'indeterminate', reason: 'availability-time-unknown' };
  if (!head)
    return {
      status: 'unavailable',
      reason: published.length ? 'not-available-by-cutoff' : 'not-published-by-cutoff'
    };
  if (ordered[1]?.sequence === head.sequence)
    return { status: 'indeterminate', reason: 'ambiguous-revision' };
  return { row: head };
}

export function selectEvidence(bundle, request) {
  assert.equal(bundle.schema, 'synthetic-revision-snapshots@1');
  assert.equal(bundle.synthetic, true, 'this reader accepts its synthetic format only');
  const ids = new Set();
  for (const row of bundle.observations) {
    assert.ok(!ids.has(row.id), 'duplicate record ID');
    ids.add(row.id);
    assert.ok(Number.isSafeInteger(row.sequence) && row.sequence > 0, 'invalid revision sequence');
    assert.ok(
      row.unit &&
        row.lineage &&
        row.source &&
        bundle.sources.some((s) => s.id === row.source && s.timeZone),
      'incomplete provenance'
    );
    const publication = instant(row.publishedAt);
    if (row.availableAt !== null)
      assert.ok(instant(row.availableAt) >= publication, 'availability precedes publication');
  }
  for (const id of request.inspectIds) assert.ok(ids.has(id), 'unknown inspection ID');
  const cutoff = instant(request.asOf);
  const view = (stream) =>
    lookup(
      bundle.observations.filter(
        (r) => r.stream === stream && r.observationDate === request.observationDate
      ),
      cutoff
    );
  const selected = [];
  // Freeze the *reported* rejected IDs, not the input search. Future additions are
  // considered by lookup but cannot change an earlier selection or its frozen receipt.
  const done = (status, reason) => ({
    id: request.id,
    status,
    reason,
    selected,
    forbidden: request.inspectIds.filter((id) => !selected.includes(id))
  });
  const first = view(request.primaryStream);
  if (!first.row) return done(first.status, first.reason);
  if (first.row.unit !== request.expectedUnit) return done('not-comparable', 'unit-conflict');
  selected.push(first.row.id);
  if (!request.comparisonStream) return done('selected', 'latest-eligible-revision');
  const peer = view(request.comparisonStream);
  if (!peer.row) return done(peer.status, peer.reason);
  if (peer.row.unit !== first.row.unit) return done('not-comparable', 'unit-conflict');
  if (peer.row.lineage === first.row.lineage) return done('not-independent', 'shared-lineage');
  selected.push(peer.row.id);
  return done('selected', 'independent-lineages');
}

export function readFixture() {
  const here = (name) => readFileSync(new URL(name, import.meta.url));
  const bytes = here('bundle.json');
  return {
    bundle: JSON.parse(bytes),
    inputSha256: createHash('sha256').update(bytes).digest('hex'),
    expected: JSON.parse(here('expected.json'))
  };
}

export function verifyReplay(inputSha256, outcomes, frozen) {
  assert.equal(inputSha256, frozen.inputSha256, 'input digest differs from the frozen fixture');
  assert.deepEqual(outcomes, frozen.outcomes, 'selection differs from the authored oracle');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { bundle, inputSha256, expected } = readFixture();
    const args = process.argv.slice(2);
    assert.ok(
      args.length === 0 ||
        (args.length === 1 && args[0] === '--check') ||
        (args.length === 2 && args[0] === '--case'),
      'usage: node read.mjs [--check | --case CASE_ID]'
    );
    const outcomes = bundle.cases.map((c) => selectEvidence(bundle, c));
    if (args[0] === '--check') {
      verifyReplay(inputSha256, outcomes, expected);
      console.log(
        JSON.stringify({ synthetic: true, inputSha256, verified: outcomes.length, modelCalls: 0 })
      );
    } else {
      const shown = args[0] === '--case' ? outcomes.filter((c) => c.id === args[1]) : outcomes;
      assert.ok(shown.length, 'unknown case ID');
      const evidence = shown.map((outcome) => ({
        ...outcome,
        records: outcome.selected.map((id) => bundle.observations.find((r) => r.id === id))
      }));
      console.log(JSON.stringify({ synthetic: true, inputSha256, outcomes: evidence }, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
