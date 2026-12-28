import { FundDataError } from './errors.mts';
import { exact, object } from './input.mts';
import { fundObservation } from './fund-observation.mts';
import { compareFundColumnBasis, type FundColumn } from './fund-column-basis.mts';

/** One bounded JSON adapter for the two local entrypoints. No source lookup or comparison algorithm here. */
function column(raw: unknown): FundColumn {
  if (!object(raw)) throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  if (raw.kind === 'observation') {
    const input = exact(raw, ['kind', 'row']);
    const row = fundObservation(input.row);
    // As with existing MCP local observation rows, an input file or tool
    // argument cannot by itself certify a verified provider response.
    return { kind: 'observation', row: { ...row, source: {
      ...row.source, identityEvidence: row.source.identityEvidence === 'verified-response' ? 'request-only' : row.source.identityEvidence
    } } };
  }
  if (raw.kind !== 'fund-record' && raw.kind !== 'benchmark')
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  const input = exact(raw, ['kind', 'profile', 'row']);
  if (!object(input.profile) || !object(input.row))
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  // The original basis reader validates the profile and record through
  // readFundSeries. Do not reinterpret units, metadata or values here.
  return input as unknown as FundColumn;
}
export function compareLocalFundColumnBasis(raw: unknown) {
  try {
    const input = exact(raw, ['left', 'right', 'knownBy']);
    if (Buffer.byteLength(JSON.stringify(input)) > 131072) throw Error('FUND_DATA_INPUT_TOO_LARGE');
    if (typeof input.knownBy !== 'string') throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
    return compareFundColumnBasis(column(input.left), column(input.right), input.knownBy);
  } catch (error) {
    // Raw JSON is not a TypeScript caller. Normalize even unexpected validator
    // errors to a bounded code; do not expose property names or payload text.
    if (error instanceof Error && error.message === 'FUND_DATA_INPUT_TOO_LARGE') throw error;
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  }
}
