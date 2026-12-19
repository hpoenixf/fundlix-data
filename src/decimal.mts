import { FundDataError } from './errors.mts';
import { decimalPattern } from './fund-observation.mts';

export function validateTolerance(tolerance: string) {
  if (typeof tolerance !== 'string' || !decimalPattern.test(tolerance))
    throw new FundDataError('FUND_DATA_INVALID_TOLERANCE');
}

// Match the observation contract's twelve decimal places without floating-point rounding.
export function scaled(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(12, '0'));
}

function decimal(value: bigint) {
  const digits = value.toString().padStart(13, '0');
  return (digits.slice(0, -12) + '.' + digits.slice(-12)).replace(/\.?0+$/, '');
}

export function compareDecimals(a: string, b: string, tolerance: string) {
  const delta = scaled(a) - scaled(b);
  const difference = delta < 0n ? -delta : delta;
  return {
    status: difference <= scaled(tolerance) ? 'match' : 'conflict',
    difference: decimal(difference)
  } as const;
}
