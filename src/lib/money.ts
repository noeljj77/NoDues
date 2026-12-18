import type { Paise } from '../domain/types.ts';

/** Throws unless `value` is a whole number of paise that adds up exactly. */
export function assertPaise(value: number, label = 'amount'): asserts value is Paise {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a whole number of paise, got ${String(value)}`);
  }
}

const rupeeGrouping = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/**
 * Formats paise as Indian rupees with Indian digit grouping: 12345600 → "₹1,23,456.00".
 * The rupees are grouped with Intl and the paise are appended as integers, so no
 * floating-point rounding is involved.
 */
export function formatInr(paise: Paise): string {
  assertPaise(paise);
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = rupeeGrouping.format(Math.trunc(abs / 100));
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}₹${rupees}.${fraction}`;
}

/** Paise as a plain decimal with two places and no grouping: 54251 → "542.51". */
export function paiseToDecimal(paise: Paise): string {
  assertPaise(paise);
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${String(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
}
