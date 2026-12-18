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

/**
 * Reads an amount the user typed, in rupees, as paise. Accepts "245.5", "₹1,113",
 * "1,23,456.00", " 60 " and, if `allowNegative`, "-0.25". Returns null for
 * anything else, including more than two decimals, so nothing is silently rounded.
 * Parsed from the digits, never through a float.
 */
export function parseRupees(input: string, { allowNegative = false } = {}): Paise | null {
  const text = input.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  const match = /^([-−]?)(\d{0,11})(?:\.(\d{0,2}))?$/.exec(text);
  if (!match) return null;
  const [, sign = '', rupees = '', fraction] = match;
  if (rupees === '' && !fraction) return null;
  if (sign && !allowNegative) return null;
  const paise = Number(rupees || '0') * 100 + Number((fraction ?? '').padEnd(2, '0'));
  return sign && paise !== 0 ? -paise : paise;
}

/** Paise as a plain decimal with two places and no grouping: 54251 → "542.51". */
export function paiseToDecimal(paise: Paise): string {
  assertPaise(paise);
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${String(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
}
