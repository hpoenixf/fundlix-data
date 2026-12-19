/** Stable public failures. Provider response statuses are returned separately. */
export type FundDataErrorCode =
  | 'FUND_DATA_INVALID_CONTRACT'
  | 'FUND_DATA_AMBIGUOUS_OBSERVATION'
  | 'FUND_DATA_SOURCE_FAILED'
  | 'FUND_DATA_CANCELLED'
  | 'FUND_DATA_INVALID_TOLERANCE'
  | 'FUND_DATA_UNSUPPORTED_COMPARISON'
  | 'FUND_DATA_INVALID_RANGE'
  | 'FUND_DATA_INCONSISTENT_SERIES'
  | 'FUND_DATA_UNSUPPORTED_HISTORY'
  | 'FUND_DATA_INVALID_DATE'
  | 'FUND_DATA_INVALID_HOLDINGS_REQUEST'
  | 'FUND_DATA_INVALID_NAV_REQUEST';

export class FundDataError extends Error {
  readonly code: FundDataErrorCode;
  constructor(code: FundDataErrorCode) {
    super(code);
    this.name = 'FundDataError';
    this.code = code;
  }
}
