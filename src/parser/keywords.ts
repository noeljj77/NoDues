import type { LineKind } from '../domain/types.ts';

/** What a line's words say it is, before its numbers are looked at. */
export type LineRole =
  | Exclude<LineKind, 'item'>
  | 'subtotal'
  | 'total'
  /** Header, footer and other text that is not money: GSTIN, table, date, thank-you. */
  | 'noise'
  /** The row of column names above the items: "Item Qty Rate Amount". */
  | 'columns';

/**
 * Lowercases a word and undoes common misreads of letters as digits, so "T0TAL" is "total".
 * A word with no letters at all, like "150.00", becomes empty.
 */
export function normalizeWord(word: string): string {
  if (!/[a-z]/i.test(word)) return '';
  return word
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/5/g, 's')
    .replace(/[^a-z/&]/g, '');
}

/** True when `a` and `b` differ by at most one letter added, removed, changed or swapped. */
export function nearlyEqual(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  return (
    swapped ||
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1)
  );
}

/**
 * Short keywords must match exactly; longer ones may have one letter misread. Noise words
 * always match exactly, so "Water" is not "waiter".
 */
function wordMatches(word: string, keyword: string, fuzzy: boolean): boolean {
  return fuzzy && keyword.length >= 5 ? nearlyEqual(word, keyword) : word === keyword;
}

/**
 * Each role and the phrases that mark it, checked in this order: "total qty" is not a total,
 * "sub total" is not the grand total, and "bill amount" is money even though "bill" alone is noise.
 */
const phrases: [LineRole, string[]][] = [
  [
    'noise',
    [
      'total qty',
      'total quantity',
      'total items',
      'no of items',
      'items',
      'qty',
      'gstin',
      'gst no',
      'gst in',
      'lic no',
    ],
  ],
  ['roundoff', ['round off', 'roundoff', 'rounded off', 'rounding', 'r/o', 'ro']],
  ['discount', ['discount', 'disc', 'less', 'offer', 'coupon', 'promo', 'savings']],
  ['tax', ['service tax', 'cgst', 'sgst', 'igst', 'utgst', 'gst', 'vat', 'cess', 'tax']],
  ['service', ['service charge', 'service chg', 'service', 'sc', 's/c', 'svc']],
  [
    'subtotal',
    [
      'sub total',
      'subtotal',
      'item total',
      'food total',
      'gross amount',
      'gross total',
      'basic amount',
    ],
  ],
  [
    'total',
    [
      'grand total',
      'net amount',
      'net amt',
      'bill amount',
      'total amount',
      'amount payable',
      'amount due',
      'net payable',
      'net total',
      'payable',
      'total',
      'tot',
    ],
  ],
  [
    'other',
    [
      'packing',
      'packaging',
      'container',
      'parcel',
      'delivery',
      'convenience',
      'platform fee',
      'tip',
      'cover charge',
    ],
  ],
  [
    'noise',
    [
      'fssai',
      'table',
      'tbl',
      'bill',
      'inv',
      'invoice',
      'kot',
      'order',
      'token',
      'takeaway',
      'date',
      'time',
      'cashier',
      'steward',
      'captain',
      'waiter',
      'server',
      'pax',
      'covers',
      'guests',
      'ph',
      'phone',
      'mob',
      'mobile',
      'tel',
      'email',
      'thank',
      'thanks',
      'visit',
      'welcome',
      'powered',
      'cash',
      'change',
      'card',
      'credit card',
      'debit card',
      'eft',
      'auth',
      'trn',
      'call',
      'upi',
      'paid',
      'tendered',
      'balance',
      'hsn',
      'sac',
    ],
  ],
];

const rules = phrases.map(([role, list]) => ({
  role,
  fuzzy: role !== 'noise',
  phrases: list.map((phrase) => phrase.split(' ')),
}));

/** Words that go with a charge or a total without making it a dish: "VAT 20% on Liquor". */
const fillerWords =
  'charge charges fee fees tax taxes on at of for and & rs inr no amt amount value total food liquor bar beverage beverages kitchen incl inclusive included extra aed dhs';
const chargeWords = new Set([
  ...fillerWords.split(' '),
  ...phrases.flatMap(([, list]) => list.flatMap((phrase) => phrase.split(' '))),
]);

/** Dishes and drinks that contain a keyword: "RO Water" is not a round-off. */
const dishes = [
  'ro water',
  'bone less',
  'less sugar',
  'less sweet',
  'less spicy',
  'less oil',
  'less ice',
  'welcome drink',
  'date shake',
  'tater tot',
].map((dish) => dish.split(' '));

/** True when the line has a word no charge, total or footer line would have: "Tip Top Ice Cream". */
export function hasDishWord(words: readonly string[]): boolean {
  return words
    .map(normalizeWord)
    .some((word) => word.length > 1 && ![...chargeWords].some((k) => wordMatches(word, k, true)));
}

const columnWords = new Set([
  'item',
  'items',
  'qty',
  'quantity',
  'rate',
  'price',
  'amount',
  'amt',
  'description',
  'particulars',
  'sl',
  'sno',
  'no',
  'value',
  'unit',
]);

/** True when the phrase appears in the words, in order, or run together as one word. */
function hasPhrase(words: readonly string[], phrase: readonly string[], fuzzy: boolean): boolean {
  const joined = phrase.join('');
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    if (phrase.length > 1 && joined.length >= 5 && wordMatches(word, joined, fuzzy)) return true;
    if (phrase.every((part, j) => wordMatches(words[i + j] ?? '', part, fuzzy))) return true;
  }
  return false;
}

/**
 * The role of a line from its words, ignoring numbers, or null for an ordinary item.
 * `words` are the line's words in order, as printed.
 */
export function roleOf(words: readonly string[]): LineRole | null {
  const normal = words.map(normalizeWord).filter((word) => word !== '');
  if (normal.length === 0) return null;
  if (normal.length >= 2 && normal.every((word) => columnWords.has(word))) return 'columns';
  if (dishes.some((dish) => hasPhrase(normal, dish, false))) return null;
  for (const { role, fuzzy, phrases: list } of rules) {
    if (list.some((phrase) => hasPhrase(normal, phrase, fuzzy))) return role;
  }
  return null;
}

// The reader can run a label into the date: "DATE12/12/26".
const datePattern = /(?:^|\D)\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/;
const monthPattern =
  /\b\d{1,2}[ -](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ -]\d{2,4}\b/i;

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

/** The date on a line as yyyy-mm-dd, read day first as Indian bills print it, or null. */
export function readDate(text: string): string | null {
  const numeric = /(?:^|\D)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(text);
  const named = /\b(\d{1,2})[ -]([a-z]{3})[a-z]*[ -,]+(\d{4}|\d{2})\b/i.exec(text);
  const [, d, m, y] = numeric ?? named ?? [];
  if (!d || !m || !y) return null;
  const day = Number(d);
  const month = numeric ? Number(m) : months.indexOf(m.toLowerCase()) + 1;
  const year = Number(y) + (y.length === 2 ? 2000 : 0);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** True for a line with a date or a time on it, which is never money. */
export function hasDate(text: string): boolean {
  return datePattern.test(text) || monthPattern.test(text);
}
