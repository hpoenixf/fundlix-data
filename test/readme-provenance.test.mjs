import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectFundObservation, selectFundHistory } from '../src/index.mts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const { query, observations } = JSON.parse(read('examples/fund-observations.v1.json'));

test('README visual presents the actual synthetic observations without conflating metrics or missing values', () => {
  const nav = selectFundObservation(query, observations).observation;
  const close = selectFundObservation({ ...query, metric: 'close' }, observations).observation;
  const missingDay = selectFundHistory(query, observations, '2028-02-28').days[0];
  assert.deepEqual([nav.metric, close.metric], ['unit-nav', 'close']);
  assert.deepEqual([nav.value, close.value], ['1.2345', '1.3200']);
  assert.equal(nav.observedOn, close.observedOn);
  for (const row of [nav, close]) {
    assert.equal(row.currency, 'CNY');
    assert.equal(row.unit, 'currency-per-share');
    assert.equal(row.source.provider, 'fixture');
    assert.equal(row.source.identityEvidence, 'synthetic');
  }
  assert.equal(missingDay.query.on, '2028-02-28');
  assert.equal(missingDay.status, 'missing');
  assert.equal(missingDay.reason, 'no-exact-observation');
  assert.equal(missingDay.observation, null);
  const files = JSON.parse(read('package.json')).files;
  for (const [locale, readme] of [['en', 'README.md'], ['zh-CN', 'README.zh-CN.md']]) {
    const image = 'assets/data-provenance.' + locale + '.svg';
    assert.ok(files.includes(image), image);
    const markdown = read(readme), svg = read(image);
    for (const token of [nav.observedOn, nav.value, nav.source.reference, close.value, close.source.reference,
      missingDay.query.on, 'missing', 'observation: null']) {
      assert.ok(svg.includes(token), locale + ': ' + token);
    }
    const match = markdown.match(/!\[([^\]]+)\]\(assets\/data-provenance\.[^)]+\)/);
    assert.ok(match);
    assert.ok(markdown.includes('](' + image + ')'));
    for (const token of [nav.value, close.value, nav.source.reference, close.source.reference,
      missingDay.query.on, 'null']) assert.ok(match[1].includes(token), locale + ' alt: ' + token);
    for (const token of ['"currency": "CNY"', '"unit": "currency-per-share"', '"provider": "fixture"',
      'npm exec --yes --ignore-scripts --package=@fundlix/data@1.8.0 -- fundlix-data',
      '--input sample.json --from 2028-02-28', 'PROVIDERS.md']) assert.ok(markdown.includes(token));
    assert.match(svg, /<title[^>]*>[^<]+<\/title>/);
    assert.match(svg, /<desc[^>]*>[^<]+<\/desc>/);
    assert.doesNotMatch(svg, /<script|<image|<foreignObject|\bhref=/i);
  }
});
