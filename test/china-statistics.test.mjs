import assert from 'node:assert/strict';
import test from 'node:test';
import { readChinaCpi, readConsumption, readWage } from '../src/index.mts';
import { cpi, spending, wage, knownBy } from '../examples/research-inputs.mjs';
test('CPI vintage retains opposite signs, corrections, missing months and base changes', () => {
  const read = (day) => readChinaCpi('2025-12', day, cpi);
  assert.equal(read('2026-01-08').yearOnYear.row, null);
  assert.equal(read('2026-01-10').yearOnYear.row.value, 0.6);
  assert.equal(read('2026-01-10').monthOnMonth.row.value, -0.2);
  assert.equal(read(knownBy).yearOnYear.history.length, 2);
  assert.equal(read(knownBy).yearOnYear.row.value, 0.5);
  assert.equal(readChinaCpi('2025-11', knownBy, cpi).monthOnMonth.status, 'missing');
  const jan = {
    ...cpi[1],
    period: '2026-01',
    disclosedOn: '2026-02-10',
    comparisonPeriod: '2025-12',
    baseYear: 2025,
    classification: 'new',
    value: 0
  };
  const r = readChinaCpi('2026-01', '2026-02-12', [...cpi, jan]);
  assert.equal(r.monthOnMonth.row.value, 0);
  assert.equal(r.monthOnMonth.row.classification, 'new');
  assert.throws(() => readChinaCpi('2026-01', '2026-02-12', [{ ...jan, unit: 'points' }]));
  assert.throws(() =>
    readChinaCpi('2026-01', '2026-02-12', [{ ...jan, comparisonPeriod: '2026-12' }])
  );
});
test('consumption preserves household and rental uncertainty without geographic fallback', () => {
  const province = { ...spending, level: 'province', region: 'same' };
  const rows = [spending, province, { ...province, category: 'housing', value: 3000 }];
  const read = (patch) => readConsumption({ ...province, knownBy, ...patch }, rows);
  for (const patch of [
    { level: 'city' },
    { year: 2024 },
    { basis: 'household' },
    { classification: 'new' },
    { frequency: 'monthly' },
    { scope: 'urban' },
    { knownBy: '2025-12-31' }
  ])
    assert.ok(read(patch).every((x) => x.row === null));
  assert.equal(read({})[0].row.householdSize, null);
  assert.equal(read({})[1].row.imputedRent, null);
  assert.equal(read({})[1].row.value, 3000);
  assert.equal(read({})[2].row, null);
});
test('two wage margins cannot be joined into one city or job estimate', () => {
  const regional = {
    ...wage,
    region: 'East',
    level: 'region',
    industry: null,
    table: 'Table 2',
    rowName: 'East'
  };
  const rows = [
    wage,
    regional,
    { ...wage, employer: 'urban-nonprivate', value: 96000 },
    { ...wage, employer: 'above-designated-size', occupation: 'technical', value: 99000 }
  ];
  const read = (patch) => readWage({ ...wage, knownBy, ...patch }, rows);
  assert.equal(read({}).row.includesFreelance, false);
  assert.equal(read(regional).row.table, 'Table 2');
  assert.equal(
    read({ employer: 'above-designated-size', occupation: 'technical' }).row.value,
    99000
  );
  for (const patch of [
    { region: 'East', level: 'region' },
    { region: 'city', level: 'city', occupation: 'technical' },
    { statistic: 'median' },
    { tax: 'after' },
    { classification: 'old' },
    { year: 2024 },
    { knownBy: '2026-01-01' }
  ])
    assert.equal(read(patch).row, null);
  const growth = {
    ...wage,
    unit: 'percent',
    value: null,
    growthPercent: 1.5,
    measure: 'nominal-growth'
  };
  assert.equal(readWage({ ...growth, knownBy }, [growth]).row.growthPercent, 1.5);
  assert.equal(readWage({ ...growth, knownBy, measure: 'real-growth' }, [growth]).row, null);
});

test('missing published cell keeps its locator and is not a numeric zero', () => {
  const result = readChinaCpi('2025-12', knownBy, [{ ...cpi[0], value: null }]);
  assert.equal(result.yearOnYear.status, 'missing');
  assert.equal(result.yearOnYear.row.table, 'Table 1');
  assert.equal(result.yearOnYear.row.value, null);
});

test('partial-year numbers cannot become full-year consumption, wage or wage growth', () => {
  const dates = { year: 2025, disclosedOn: '2025-07-15', retrievedAt: '2026-03-01T00:00:00Z' };
  const readSpend = (row, knownBy) => readConsumption({ ...row, knownBy }, [row])[0];
  const readPay = (row, knownBy) => readWage({ ...row, knownBy }, [row]);
  const annualGrowth = { ...wage, measure: 'real-growth', unit: 'percent', value: null, growthPercent: 0 };
  for (const [sample, read] of [[spending, readSpend], [wage, readPay], [annualGrowth, readPay]]) {
    const row = { ...sample, ...dates };
    for (const disclosedOn of ['2025-07-15', '2025-12-30']) {
      assert.throws(() => read({ ...row, disclosedOn }, '2026-02-01'), { code: 'FUND_DATA_INVALID_CONTRACT' });
    }
    // A date boundary is not a release calendar. Require the source's actual disclosure date.
    for (const disclosedOn of ['2025-12-31', '2026-01-19']) {
      const published = { ...row, disclosedOn };
      assert.equal(read(published, '2025-12-30').status, 'missing');
      assert.deepEqual(read(published, disclosedOn).row, published);
    }
    const blank = { ...row, value: null, ...(sample === annualGrowth ? { growthPercent: null } : {}) };
    assert.equal(read(blank, dates.disclosedOn).status, 'missing');
  }
  const monthly = { ...spending, ...dates, frequency: 'monthly' };
  assert.deepEqual(readSpend(monthly, dates.disclosedOn).row, monthly);
});
