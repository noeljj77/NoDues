import type { Paise } from '../domain/types.ts';
import { assertPaise, paiseToDecimal } from '../lib/money.ts';
import { validateUpiId } from './vpa.ts';

/** UPI apps truncate or reject long names and notes, so both are capped. */
const MAX_TEXT = 50;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Makes text safe for a UPI field: printable ASCII only (some UPI apps reject
 * other characters), single spaces, capped in length.
 */
export function cleanUpiText(text: string, max = MAX_TEXT): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** The `am` value: paise as rupees with exactly two decimals, e.g. 54251 → "542.51". */
export function formatUpiAmount(paise: Paise): string {
  assertPaise(paise);
  if (paise <= 0) throw new RangeError('A UPI request needs an amount above ₹0.');
  return paiseToDecimal(paise);
}

/** A short note for the request: "NoDues: Barbeque Nation 18 Dec". */
export function buildUpiNote(restaurant: string | null, billedAt: Date): string {
  const date = `${String(billedAt.getDate())} ${MONTHS[billedAt.getMonth()] ?? ''}`;
  const prefix = 'NoDues: ';
  const room = MAX_TEXT - prefix.length - date.length - 1;
  const place = cleanUpiText(restaurant ?? '', room) || 'bill';
  return `${prefix}${place} ${date}`;
}

export interface UpiRequest {
  /** The UPI ID of the person who paid the bill. */
  payeeVpa: string;
  payeeName: string;
  amountPaise: Paise;
  note: string;
}

/**
 * Builds a person-to-person `upi://pay` link. There are deliberately no merchant
 * fields (`mc`, `tr`, `mode`). Every value is URL-encoded, except that the `@`
 * in the UPI ID is kept as is, because some UPI apps don't decode `%40`.
 *
 * @throws {Error} if the UPI ID is invalid or the amount isn't above zero.
 */
export function buildUpiUri({ payeeVpa, payeeName, amountPaise, note }: UpiRequest): string {
  const vpa = validateUpiId(payeeVpa);
  if (!vpa.ok) throw new Error(`Invalid UPI ID (${vpa.reason}).`);
  const amount = formatUpiAmount(amountPaise);
  const name = cleanUpiText(payeeName) || vpa.value.slice(0, vpa.value.lastIndexOf('@'));

  const params = [
    ['pa', encodeURIComponent(vpa.value).replace(/%40/g, '@')],
    ['pn', encodeURIComponent(name)],
    ['am', amount],
    ['cu', 'INR'],
    ['tn', encodeURIComponent(cleanUpiText(note))],
  ];
  return `upi://pay?${params.map(([k, v]) => `${k ?? ''}=${v ?? ''}`).join('&')}`;
}
