export { FundDataError, type FundDataErrorCode } from './errors.mts';
export {
  fundIdentity,
  fundObservation,
  fundQuery,
  selectFundHistory,
  selectFundObservation
} from './fund-observation.mts';

export type {
  FundHistory,
  ObservationStatus,
  FundIdentity,
  FundMetric,
  FundObservation,
  FundObservationResult,
  FundQuery
} from './fund-observation.mts';

export { readHiThinkUnitNav, readHiThinkNavMonth } from './hithink-nav.mts';

export { createSecEdgarReader, SecEdgarError } from './sec-edgar-annual-revenue.mts';

export { readBankOfCanadaUsdCad } from './boc-fx.mts';
export { readHiThinkHoldings, type HoldingsRequest } from './hithink-holdings.mts';
export { checkEuroReferenceRate } from './eur-usd.mts';

export {
  readFund,
  compareFundObservations,
  type FundSource,
  type FundComparison
} from './fund-source.mts';

export { readFredDgs10, readSofr } from './us-rates.mts';
export {
  readAlpacaClose,
  readUsClose,
  compareUsCloses,
  type CloseProvider,
  type UsSymbol
} from './us-close.mts';
export type { ReferenceOptions, KeyOptions, ReferenceFailure } from './reference-http.mts';
export { readCpiU } from './us-cpi.mts';
export { readHiThinkAdjustedCloses } from './hithink-market.mts';
export {
  selectFundProfile,
  type FundProfile,
  type ProfileQuery,
  type Publication,
  type Benchmark
} from './research-profile.mts';
export {
  compareAnnualReturns,
  type AnnualComparison,
  type SeriesFx
} from './annual-comparison.mts';
export {
  rankCsi300PE,
  compareIndexWeights,
  type ValuationRequest,
  type MonthEndPE,
  type PortfolioDisclosure,
  type IndexWeights,
  type WeightRequest
} from './index-research.mts';
