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
  readFundSeries,
  readFxSeries,
  type FundRecord,
  type BenchmarkLevel,
  type FxRecord
} from './disclosures.mts';
export {
  readCsi300PE,
  readIndexWeights,
  type MonthEndPE,
  type IndexWeights
} from './index-research.mts';
export {
  readMarketCalendar,
  readNavDisclosures,
  type MarketSession,
  type NavDisclosure
} from './market-calendar.mts';
export { mapWindCloses, type WindCloseProjection } from './wind-projection.mts';
export {
  readChinaCpi,
  readConsumption,
  readWage,
  type ChinaCpi,
  type Consumption,
  type Wage
} from './china-statistics.mts';
export { selectSofrAsOf } from './sofr-history.mts';
export {
  csi300OwnerContract, inspectCsi300Snapshot, type WindCsi300Evidence,
  majorIndexOwnerContracts, inspectMajorIndexSnapshot, type MajorIndexId, type WindMajorIndexEvidence,
  indexBreadthOwnerContracts, inspectIndexBreadth, type IndexBreadthId, type WindIndexBreadthEvidence
} from './wind-index-snapshot.mts';
export { compareFundColumnBasis, compareFundIntervalBasis, type FundColumn, type FundIntervalMetric, type FundIntervalQuery } from './fund-column-basis.mts';
export { selectFundFeeNotice, type FundFeeNotice, type FundFeeNoticeQuery, type FundFeeType, type FundFeeRate } from './fund-fee-notice.mts';
export { selectFundHoldingsReport, type FundHoldingsReport, type FundHoldingsReportQuery, type FundHoldingAsset, type FundHoldingScope, type FundHoldingRecord } from './fund-holdings-report.mts';
