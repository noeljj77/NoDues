import type { Paise } from '../domain/types.ts';

/** A number printed on the bill, read as paise. */
export interface BillNumber {
  paise: Paise;
  /** Printed with a decimal part, like "240.00", rather than "240". */
  decimals: boolean;
  /** Printed with digit grouping, like "1,280.00". */
  grouped: boolean;
  /** A letter had to be read as a digit (O as 0, l as 1, S as 5), so it may be wrong. */
  fixed: boolean;
}

/** Letters the reader often returns for digits. */
const lookalikes: Record<string, string> = {
  O: '0',
  o: '0',
  D: '0',
  I: '1',
  l: '1',
  '|': '1',
  i: '1',
  S: '5',
  s: '5',
};

const currency = /^(?:rs\.?|inr|₹|[$€£]|aed|dhs?\.?)(?![a-z])/i;
const dash = /[-−–—]/;

/**
 * Reads a token from a bill line as an amount, or returns null if it isn't one. Handles
 * "240.00", "240", "1,280.00", Indian grouping "1,23,456.00", a comma as the decimal point
 * ("1501,00"), "Rs.240", "₹240", "-0.50", "0.50-", and letters misread as digits ("1O0.00").
 * Percentages, dates, times and codes are not amounts.
 */
export function readNumber(token: string): BillNumber | null {
  let text = token.replace(currency, '');
  if (text === '' || text.endsWith('%')) return null;
  // "700/-" is how many bills write ₹700.
  text = text.replace(/\/[-=]?$/, '');
  // A quantity with three decimals: "2.000".
  text = text.replace(/^(\d{1,3})\.000$/, '$1.00');

  let negative = false;
  if (dash.test(text[0] ?? '')) {
    negative = true;
    text = text.slice(1);
  } else if (text.length > 1 && dash.test(text.at(-1) ?? '')) {
    negative = true;
    text = text.slice(0, -1);
  }
  text = text.replace(currency, '');
  if (!/\d/.test(text)) return null;

  let fixed = false;
  let swaps = 0;
  text = text.replace(/[OoDIli|Ss]/g, (letter) => {
    fixed = true;
    swaps += 1;
    return lookalikes[letter] ?? letter;
  });
  // A word with a digit in it ("12in", "500ml", "FLAT100") is not a misread number.
  if (swaps > 2 || (swaps > 0 && swaps * 2 >= text.length)) return null;
  if (!/^[\d.,]+$/.test(text) || !/^\d/.test(text)) return null;

  const separators = text.replace(/\d/g, '');
  let whole: string;
  let fraction = '';
  const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
  const tail = last === -1 ? '' : text.slice(last + 1);
  // One or two digits after the last mark make it a decimal point; "1,280" is grouping.
  const decimalPoint = last !== -1 && (tail.length === 1 || tail.length === 2);
  if (decimalPoint) {
    whole = text.slice(0, last);
    fraction = tail;
  } else {
    whole = text;
  }
  const grouped = /[.,]/.test(whole);
  if (grouped && !/^\d{1,3}(?:[.,]\d{2,3})*$/.test(whole)) return null;
  if (!decimalPoint && separators.includes('.')) return null;
  const digits = whole.replace(/[.,]/g, '');
  if (digits.length > 9) return null;

  const paise = Number(digits) * 100 + Number(fraction.padEnd(2, '0'));
  return {
    paise: negative && paise !== 0 ? -paise : paise,
    decimals: decimalPoint,
    grouped,
    fixed,
  };
}

/** A quantity some bills print with decimals: "2.00". Only its place on the line tells it from money. */
export function isDecimalQuantity(n: BillNumber): boolean {
  return n.decimals && !n.grouped && n.paise >= 100 && n.paise <= 9_900 && n.paise % 100 === 0;
}

/** A small whole number that could be a quantity: "2", not "2.00" or "1,000". */
export function isQuantity(n: BillNumber): boolean {
  return !n.decimals && !n.grouped && n.paise >= 100 && n.paise <= 99_900 && n.paise % 100 === 0;
}
