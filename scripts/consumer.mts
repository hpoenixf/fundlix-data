// Compiled in the empty installation directory. Import the public entry point only.
import {
  selectFundProfile,
  compareAnnualReturns,
  compareIndexWeights,
  rankCsi300PE,
  readAlpacaClose,
  readHiThinkAdjustedCloses,
  readSofr,
  readCpiU,
  readFredDgs10,
  readUsClose,
  compareUsCloses,
  type UsSymbol,
  type CloseProvider,
  FundDataError,
  type FundDataErrorCode,
  type FundIdentity,
  type FundSource,
  type FundObservation,
  type FundObservationResult,
  type FundComparison,
  type FundQuery,
  type FundHistory,
  type ObservationStatus,
  readFund,
  selectFundHistory,
  selectFundObservation,
  compareFundObservations,
  readBankOfCanadaUsdCad,
  readHiThinkHoldings,
  readHiThinkNavMonth,
  readHiThinkUnitNav,
  checkEuroReferenceRate,
  createSecEdgarReader,
  SecEdgarError,
  fundQuery,
  fundIdentity,
  fundObservation
} from '@fundlix/data';

const fund: FundIdentity = fundIdentity({ market: 'SSE', code: '999999', shareClass: null });
const query: FundQuery = fundQuery({ fund, on: '2026-12-16', knownBy: null, metric: 'unit-nav' });
const row: FundObservation = fundObservation({
  fund,
  metric: query.metric,
  basis: 'per-share-unadjusted',
  unit: 'currency-per-share',
  currency: 'CNY',
  value: '0',
  observedOn: query.on,
  reportPeriodEnd: null,
  disclosedOn: null,
  retrievedAt: '2026-12-16T12:00:00.000Z',
  status: 'available',
  source: { provider: 'fixture', reference: 'synthetic:zero', identityEvidence: 'synthetic' }
});

const read: FundSource = async (q, signal) => {
  if (q.metric !== 'unit-nav' || signal?.aborted) throw Error('query');
  return [row];
};
const result: FundObservationResult = await readFund(query, read);
const status: ObservationStatus = result.status;
if (status !== 'available' || result.observation?.value !== '0') throw Error('zero');
if (selectFundObservation(query, []).status !== 'missing') throw Error('missing');
const history: FundHistory = selectFundHistory(query, [row], '2026-12-15');
if (history.days.length !== 2 || history.latestAvailable?.value !== '0') throw Error('history');
const comparison: FundComparison = compareFundObservations(query, [], []);
if (comparison.status !== 'incomplete') throw Error('comparison');
const expected: FundDataErrorCode = 'FUND_DATA_AMBIGUOUS_OBSERVATION';
try {
  await readFund(query, [row, row]);
  throw Error('duplicate accepted');
} catch (error) {
  if (!(error instanceof FundDataError) || error.code !== expected) throw error;
}
if ((await readHiThinkHoldings({ thscode: fund.code + '.SYN' })).status !== 'forbidden')
  throw Error('missing key');
for (const fn of [
  readBankOfCanadaUsdCad,
  checkEuroReferenceRate,
  readHiThinkNavMonth,
  readHiThinkUnitNav,
  createSecEdgarReader,
  SecEdgarError
])
  if (typeof fn !== 'function') throw Error('missing export');

const symbol: UsSymbol = 'SPY';
const provider: CloseProvider = 'alphavantage';
if (
  (await readUsClose(provider, symbol, query.on)).status !== 'forbidden' ||
  (await readFredDgs10(query.on)).status !== 'forbidden'
)
  throw Error('key gate');
if ((await compareUsCloses(symbol, query.on)).status !== 'incomplete')
  throw Error('comparison gate');
if (typeof readSofr !== 'function' || typeof readCpiU !== 'function')
  throw Error('public data exports');

const iex = await readAlpacaClose('IVV', '2025-06-12');
if (iex.feed !== 'iex' || iex.status !== 'forbidden') throw Error('IEX authorization');
const adjusted = await readHiThinkAdjustedCloses({
  thscode: '510300.SH',
  from: '2025-01-06',
  through: '2025-01-08'
});
if (adjusted.status !== 'forbidden' || adjusted.unadjustedComparison !== 'incomparable')
  throw Error('adjusted quote boundary');

const noProfile = selectFundProfile({ fund, currency: 'CNY', on: query.on, knownBy: query.on }, []);
if (noProfile.status !== 'missing') throw Error('profile lookup');
for (const reader of [compareAnnualReturns, compareIndexWeights, rankCsi300PE])
  if (typeof reader !== 'function') throw Error('research exports');
