import { FundDataError } from './errors.mts';
import {
  fundQuery,
  selectFundObservation,
  type FundQuery,
  type FundObservationResult,
  decimalPattern
} from './fund-observation.mts';

type Rows = readonly unknown[];
export type FundSource =
  Rows | ((query: Readonly<FundQuery>, signal?: AbortSignal) => Rows | Promise<Rows>);

/** Use exactly one caller-selected source. Only the normalized query crosses this boundary. */
export async function readFund(
  raw: unknown,
  source: FundSource,
  { signal }: { signal?: AbortSignal } = {}
): Promise<FundObservationResult> {
  const query = fundQuery(raw);
  Object.freeze(query.fund);
  Object.freeze(query);
  if (signal?.aborted) throw new FundDataError('FUND_DATA_CANCELLED');
  let rows: Rows;
  if (typeof source === 'function') {
    let cancel: (() => void) | undefined;
    try {
      const aborted = new Promise<never>((_, reject) => {
        cancel = () => reject(new FundDataError('FUND_DATA_CANCELLED'));
        signal?.addEventListener('abort', cancel, { once: true });
      });
      const read = new Promise<Rows>((resolve) => resolve(source(query, signal)));
      rows = await Promise.race([aborted, read]);
    } catch {
      throw new FundDataError(signal?.aborted ? 'FUND_DATA_CANCELLED' : 'FUND_DATA_SOURCE_FAILED');
    } finally {
      if (cancel) signal?.removeEventListener('abort', cancel);
    }
  } else {
    rows = source;
  }
  if (signal?.aborted) throw new FundDataError('FUND_DATA_CANCELLED');
  try {
    return selectFundObservation(query, rows);
  } catch (error) {
    if (error instanceof FundDataError && error.code === 'FUND_DATA_AMBIGUOUS_OBSERVATION')
      throw new FundDataError('FUND_DATA_AMBIGUOUS_OBSERVATION');
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  }
}

// Match the observation contract's twelve decimal places without floating-point rounding.
function scaled(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(12, '0'));
}

function decimal(value: bigint) {
  const digits = value.toString().padStart(13, '0');
  return (digits.slice(0, -12) + '.' + digits.slice(-12)).replace(/\.?0+$/, '');
}

export function compareFundObservations(raw: unknown, first: Rows, second: Rows, tolerance = '0') {
  const query = fundQuery(raw);
  // A holding comparison also needs a security identifier, absent from this query schema.
  if (query.metric === 'holding-weight')
    throw new FundDataError('FUND_DATA_UNSUPPORTED_COMPARISON');
  if (typeof tolerance !== 'string' || !decimalPattern.test(tolerance))
    throw new FundDataError('FUND_DATA_INVALID_TOLERANCE');
  const left = selectFundObservation(query, first);
  const right = selectFundObservation(query, second);
  const a = left.observation;
  const b = right.observation;
  const syntheticA = a?.source.identityEvidence === 'synthetic';
  const syntheticB = b?.source.identityEvidence === 'synthetic';
  const result = {
    schemaVersion: 'fundlix-fund-comparison@1',
    left,
    right,
    tolerance,
    synthetic: syntheticA || syntheticB
  } as const;
  if (a?.value == null || b?.value == null)
    return { ...result, status: 'incomplete', difference: null } as const;
  if (a.source.identityEvidence === 'request-only' || b.source.identityEvidence === 'request-only')
    return { ...result, status: 'unverified', difference: null } as const;
  if (
    a.currency !== b.currency ||
    syntheticA !== syntheticB ||
    a.source.provider === b.source.provider ||
    a.source.reference === b.source.reference
  )
    return { ...result, status: 'incomparable', difference: null } as const;
  const delta = scaled(a.value) - scaled(b.value);
  const difference = delta < 0n ? -delta : delta;
  return {
    ...result,
    status: difference <= scaled(tolerance) ? 'match' : 'conflict',
    difference: decimal(difference)
  } as const;
}

export type FundComparison = ReturnType<typeof compareFundObservations>;
