import type { LineKind, Paise } from '../domain/types.ts';
import { unionBoxes } from '../lib/bbox.ts';
import {
  hasDate,
  hasDishWord,
  normalizeWord,
  readDate,
  roleOf,
  type LineRole,
} from './keywords.ts';
import { foreignCurrency } from './currency.ts';
import { isDecimalQuantity, isQuantity, readNumber, type BillNumber } from './numbers.ts';
import { checkTotal } from './total.ts';
import type { LineFlag, ParsedBill, ParsedLine, ReadLine } from './types.ts';

/** Below this, a word or number is marked as worth checking. */
export const UNSURE = 0.8;

interface Token {
  text: string;
  confidence: number;
  number: BillNumber | null;
  /** "x", "×", "*" or "@" between a quantity and a rate. */
  separator: boolean;
}

interface Row {
  lines: ReadLine[];
  role: LineRole | null;
  date: boolean;
  /** Words before the numbers at the end of the line. */
  head: Token[];
  /** The numbers at the end of the line, with any separators between them. */
  tail: Token[];
}

const separatorPattern = /^[x×*@]$/i;

function tokensOf(line: ReadLine): Token[] {
  const pieces = line.words?.length
    ? line.words.flatMap((word) =>
        word.text.split(/\s+/).map((text) => ({ text, confidence: word.confidence })),
      )
    : line.text.split(/\s+/).map((text) => ({ text, confidence: line.confidence }));
  return pieces.flatMap(({ text, confidence }) => {
    if (text === '') return [];
    // "@60.00" is a separator and a rate; "2x" is a quantity and a separator.
    const at = /^@(.+)$/.exec(text);
    const times = /^(\d{1,3})[x×]$/i.exec(text);
    const parts = at ? ['@', at[1] ?? ''] : times ? [times[1] ?? '', 'x'] : [text];
    return parts.map((part) => ({
      text: part,
      confidence,
      number: readNumber(part),
      separator: separatorPattern.test(part),
    }));
  });
}

/** A whole word of punctuation, like ":" or "-", which says nothing. "&" is kept. */
const isPunctuation = (token: Token) => !/[\p{L}\p{N}&]/u.test(token.text);

/** A tax code or currency printed after the amount: "4.49 T", "12.00 AED". */
const isAfterAmount = (token: Token) => /^(?:[a-z]|aed|dhs?|inr|rs)[*#.]?$/i.test(token.text);

function rowOf(line: ReadLine): Row {
  const tokens = tokensOf(line).filter((token) => !isPunctuation(token) || token.separator);
  const lastToken = tokens.at(-1);
  if (lastToken && isAfterAmount(lastToken) && tokens.at(-2)?.number?.decimals) tokens.pop();
  let split = tokens.length;
  while (split > 0) {
    const token = tokens[split - 1];
    if (!token || !(token.number || token.separator)) break;
    split -= 1;
  }
  // A separator can't start the numbers: "Coke x 2" keeps "x" with the name.
  while (tokens[split]?.separator) split += 1;
  const head = tokens.slice(0, split);
  return {
    lines: [line],
    role: roleOf(head.map((token) => token.text)),
    date: hasDate(line.text),
    head,
    tail: tokens.slice(split),
  };
}

const numbersOf = (tokens: readonly Token[]) =>
  tokens.flatMap((token) => (token.number ? [token.number] : []));

/**
 * The amount at the end of a line. With `paiseOnly`, a bare whole number (a table number, a
 * pincode) doesn't count: used where the bill prints its money with paise ("240.00").
 */
function amountOf(row: Row, paiseOnly: boolean): BillNumber | null {
  const last = row.tail.at(-1)?.number;
  if (!last) return null;
  if (paiseOnly && !last.decimals) return null;
  if (!last.decimals && !last.grouped && Math.abs(last.paise) > 9_999_900) return null;
  return last;
}

const minConfidence = (tokens: readonly Token[]) =>
  tokens.reduce((low, token) => Math.min(low, token.confidence), 1);

/** "PANEER TIKKA" reads better as "Paneer Tikka"; mixed case is left as printed. */
function tidyName(words: readonly string[], titleCase: boolean): string {
  const name = words
    .join(' ')
    .replace(/^[\s:.\-*#]+|[\s:\-*#]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!titleCase || /\p{Ll}/u.test(name) || name.replace(/[^\p{L}]/gu, '').length < 4) return name;
  return name
    .toLowerCase()
    .replace(
      /(^|[\s(&/-])(\p{L})/gu,
      (_, before: string, letter: string) => before + letter.toUpperCase(),
    );
}

/**
 * The words of the bill's name. When a logo or another script was hard to read, the scraps after
 * the name ("Carrefour m 39 ,L") are dropped.
 */
function nameWords(head: readonly Token[]): string[] {
  const unsure = minConfidence(head) < UNSURE;
  const isScrap = (token: Token) => unsure && token.text.replace(/[^\p{L}]/gu, '').length <= 2;
  let end = head.length;
  while (end > 1 && head.slice(end - 1).every(isScrap)) end -= 1;
  return head.slice(0, head.length - end >= 2 ? end : head.length).map((token) => token.text);
}

interface ItemNumbers {
  qty: number;
  unitPaise: Paise | null;
  amountPaise: Paise;
  /** The numbers don't agree, or the quantity doesn't divide the amount. */
  math: boolean;
  /** Something unreadable stood where the quantity goes. */
  unreadable: boolean;
  name: Token[];
  numbers: Token[];
}

/**
 * Works out quantity, rate and amount from an item line's numbers. Handles "2 220.00 440.00",
 * "2 440.00", "220.00 440.00", "440.00", "3 x 150.00 450.00" and a quantity before the name
 * ("4 Aloo Paratha 280"). When the numbers don't agree, the printed amount wins and the line
 * is flagged rather than guessed at. `rateFirst` is for bills whose rate comes before the quantity.
 */
function itemNumbers(row: Row, amount: BillNumber, rateFirst: boolean): ItemNumbers {
  let head = row.head;
  let tail = row.tail;
  const xAt = tail.findIndex((token) => token.separator);
  // Numbers before quantity, rate and amount belong to the name: "Chicken 65 1 220.00 220.00".
  const start = xAt > 0 ? xAt - 1 : Math.max(0, tail.length - 3);
  head = [...head, ...tail.slice(0, start)];
  tail = tail.slice(start);

  // A short unreadable word where the quantity goes ("Dal Makhani uh 280.00 280.00") is dropped.
  let unreadable = false;
  const last = head.at(-1);
  if (
    head.length > 1 &&
    last &&
    !last.number &&
    last.text.length <= 2 &&
    last.confidence < UNSURE
  ) {
    head = head.slice(0, -1);
    unreadable = true;
  }

  const numbers = numbersOf(tail);
  const used = tail.filter((token) => token.number);
  let qty: number | null = null;
  let unit: Paise | null = null;

  const first = head[0];
  if (numbers.length === 1 && first?.number && isQuantity(first.number) && head.length > 1) {
    qty = first.number.paise / 100;
    used.unshift(first);
    head = head.slice(head[1]?.separator ? 2 : 1);
  }

  if (xAt > 0) {
    const before = numbersOf(tail.slice(0, 1))[0];
    const after = numbersOf(tail.slice(2));
    if (before && isQuantity(before)) qty = before.paise / 100;
    unit = after[0]?.paise ?? null;
    if (after.length < 2 && qty !== null && unit !== null) {
      const name = head.filter((token) => !token.separator);
      return {
        qty,
        unitPaise: unit,
        amountPaise: qty * unit,
        math: false,
        unreadable,
        name,
        numbers: used,
      };
    }
  } else if (numbers.length === 3) {
    const [q, r] = numbers;
    const swapped =
      q &&
      r &&
      isQuantity(r) &&
      (q.paise / 100) * r.paise === amount.paise &&
      (rateFirst || !isQuantity(q) || (q.paise > 9_900 && r.paise <= 9_900));
    if (swapped) {
      qty = r.paise / 100;
      unit = q.paise;
    } else {
      if (q && isQuantity(q)) qty = q.paise / 100;
      unit = r?.paise ?? null;
    }
  } else if (numbers.length === 2) {
    const [n1] = numbers;
    // "2.00 440.00" is 2 at ₹220, not 220 at ₹2: a quantity is smaller than the price it gives.
    const decimalQty =
      n1 && isDecimalQuantity(n1) && n1.paise < amount.paise / (n1.paise / 100) ? n1 : null;
    if (n1 && (decimalQty || isQuantity(n1)) && n1.paise !== amount.paise) qty = n1.paise / 100;
    else unit = n1?.paise ?? null;
  }

  if (qty === null) {
    if (unit !== null && unit > 0 && amount.paise % unit === 0 && amount.paise / unit >= 1) {
      qty = amount.paise / unit;
    } else {
      qty = 1;
      unit ??= amount.paise;
    }
  }
  if (unit === null && amount.paise % qty === 0) unit = amount.paise / qty;
  const math = unit === null || unit * qty !== amount.paise || qty > 999;
  const name = head.filter((token) => !token.separator);
  return { qty, unitPaise: unit, amountPaise: amount.paise, math, unreadable, name, numbers: used };
}

function lineFrom(row: Row, kind: LineKind, amount: BillNumber, rateFirst = false): ParsedLine {
  const flags: LineFlag[] = [];
  let qty = 1;
  let unitPaise: Paise | null = null;
  let amountPaise = amount.paise;
  let nameTokens: Token[];
  let numberTokens: Token[];

  if (kind === 'item') {
    const numbers = itemNumbers(row, amount, rateFirst);
    ({ qty, unitPaise, amountPaise } = numbers);
    nameTokens = numbers.name;
    numberTokens = numbers.numbers;
    if (numbers.math) flags.push('math');
    if (numbers.unreadable) flags.push('number');
  } else {
    // A charge's name keeps any numbers but the amount: "CGST 2.5% on 1060.00".
    nameTokens = [...row.head, ...row.tail.slice(0, -1)];
    numberTokens = row.tail.slice(-1);
    if (kind === 'discount') amountPaise = -Math.abs(amountPaise);
    if (kind === 'roundoff' && /\bless\b|\(-\)/i.test(row.lines.map((l) => l.text).join(' '))) {
      amountPaise = -Math.abs(amountPaise);
    }
  }

  const name = tidyName(
    nameTokens.map((token) => token.text),
    kind === 'item',
  );
  const numberConfidence = minConfidence(numberTokens);
  const textConfidence = minConfidence(nameTokens);
  if (numberTokens.some((token) => token.number?.fixed) || numberConfidence < UNSURE) {
    if (!flags.includes('number')) flags.push('number');
  }
  if (textConfidence < UNSURE) flags.push('text');
  if (name === '') flags.push('name');

  let confidence = Math.min(numberConfidence, textConfidence);
  if (flags.includes('number')) confidence = Math.min(confidence, 0.6);
  if (flags.includes('math')) confidence = Math.min(confidence, 0.4);
  if (flags.includes('name')) confidence = Math.min(confidence, 0.3);

  return {
    kind,
    name,
    qty,
    unitPaise,
    amountPaise,
    confidence: Math.round(confidence * 100) / 100,
    bbox: unionBoxes(row.lines.map((line) => line.bbox)),
    flags,
  };
}

/** Joins a line with only words to the next line when that one has only numbers. */
function joinWrapped(rows: Row[], decimalBill: boolean): Row[] {
  const joined: Row[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const next = rows[i + 1];
    if (!row) continue;
    const wordsOnly =
      row.role !== 'noise' &&
      row.role !== 'columns' &&
      !row.date &&
      !amountOf(row, decimalBill) &&
      row.head.length > 0;
    const numbersOnly = next && next.head.length === 0 && !next.date && amountOf(next, decimalBill);
    if (wordsOnly && next && numbersOnly) {
      joined.push({
        ...row,
        lines: [...row.lines, ...next.lines],
        head: [...row.head, ...row.tail],
        tail: next.tail,
      });
      i += 1;
    } else {
      joined.push(row);
    }
  }
  return joined;
}

/** True when the line ends in a quantity, a rate and an amount that multiply out, as only items do. */
function looksPriced(row: Row): boolean {
  const [a, b, amount, ...more] = numbersOf(row.tail.slice(-3));
  if (!a || !b || !amount || more.length > 0) return false;
  const multiplies = (qty: BillNumber, rate: BillNumber) =>
    (isQuantity(qty) || isDecimalQuantity(qty)) && (qty.paise / 100) * rate.paise === amount.paise;
  return multiplies(a, b) || multiplies(b, a);
}

/** Takes off the serial numbers some bills print before each item: "1", "2.", "3)". */
function dropSerials(rows: Row[]): Row[] {
  const serialOf = (row: Row) => {
    const match = /^(\d{1,2})([.)]?)$/.exec(row.head[0]?.text ?? '');
    return match && row.head.length > 1 && row.tail.length > 0
      ? { row, n: Number(match[1]), marked: match[2] !== '' }
      : null;
  };
  const serials = rows.flatMap((row) => serialOf(row) ?? []);
  const inOrder = serials.length >= 2 && serials.every(({ n }, i) => n === i + 1);
  const headed = rows.some(
    (row) =>
      row.role === 'columns' &&
      /^(?:sl|sno|sr|srno|slno|no)$/.test(normalizeWord(row.head[0]?.text ?? '')),
  );
  if (!inOrder || !(headed || serials.length >= 3 || serials.every((s) => s.marked))) return rows;
  const numbered = new Set(serials.map((s) => s.row));
  return rows.map((row) => {
    if (!numbered.has(row)) return row;
    const head = row.head.slice(1);
    return { ...row, head, role: roleOf(head.map((token) => token.text)) };
  });
}

const chargeKinds = ['tax', 'service', 'discount', 'roundoff', 'other'] as const;
const chargeKind = (role: LineRole | null) => chargeKinds.find((kind) => kind === role);

/**
 * Turns the lines the bill reader found into a bill: items, charges, and the printed totals.
 * Header and footer text (name, address, GSTIN, table, date, thank-you) is left out. Each line
 * has a confidence, and flags saying what to check.
 */
export function parseBill(lines: readonly ReadLine[]): ParsedBill {
  let rows = lines.map(rowOf);
  const decimalNumbers = rows
    .flatMap((row) => numbersOf(row.tail))
    .filter((n) => n.decimals).length;
  const decimalBill = decimalNumbers >= 3;
  rows = dropSerials(joinWrapped(rows, decimalBill));
  const columns = rows
    .find((row) => row.role === 'columns')
    ?.head.map((t) => normalizeWord(t.text));
  const columnAt = (names: string[]) => columns?.findIndex((word) => names.includes(word)) ?? -1;
  const rateAt = columnAt(['rate', 'price']);
  const rateFirst = rateAt !== -1 && rateAt < columnAt(['qty', 'quantity']);

  let restaurant: string | null = null;
  let zone: 'head' | 'items' | 'charges' | 'after-total' = 'head';
  let printedSubtotalPaise: Paise | null = null;
  let printedTotalPaise: Paise | null = null;
  const parsed: ParsedLine[] = [];
  // Charges printed below a total: part of the bill only if that total turns out not to be the last.
  let late: ParsedLine[] = [];
  const parsedPaise = () => parsed.reduce((sum, line) => sum + line.amountPaise, 0);
  let billedOn: string | null = null;
  // Whether the first item's amount had paise. Some bills print items in whole rupees and
  // only the taxes with paise, so whole numbers are refused only above the items, or when
  // the items themselves have paise.
  let itemPaise: boolean | null = null;

  rows.forEach((read, index) => {
    let row = read;
    if (row.role === 'columns') {
      if (zone === 'head') zone = 'items';
      return;
    }
    if (row.date) {
      billedOn ??= readDate(row.lines.map((line) => line.text).join(' '));
      return;
    }
    // A dish can have a keyword in its name: "Vat 69 Whisky 1 450.00 450.00".
    const beforeTotal = zone !== 'after-total' && printedSubtotalPaise === null;
    const priced = beforeTotal && looksPriced(row);
    const dish = beforeTotal && hasDishWord(row.head.map((token) => token.text));
    if (row.role !== null && dish && priced) row = { ...row, role: null };
    if (row.role === 'noise') {
      if (!dish || zone !== 'items' || !decimalBill || !amountOf(row, true)) return;
      row = { ...row, role: null };
    }
    // Above the items a lone whole number is a pincode or table number; "Lassi 3 180" is not.
    const loneNumber = numbersOf(row.tail).length < 2;
    const paiseOnly = decimalBill && (zone === 'head' ? loneNumber : itemPaise !== false);
    let amount = amountOf(row, paiseOnly);
    if (!amount && (row.role === 'total' || row.role === 'subtotal')) {
      // Totals are often rounded to whole rupees. One near the lines' sum isn't a count of items.
      const whole = amountOf(row, false);
      const sum = parsedPaise();
      if (whole && whole.paise * 2 >= sum && whole.paise <= sum * 2) amount = whole;
    }
    // "RO" on its own can be water; a round-off is only ever a few rupees.
    if (row.role === 'roundoff' && dish && amount && Math.abs(amount.paise) >= 500) {
      row = { ...row, role: null };
    }

    if (!amount) {
      const letters = row.head
        .map((token) => token.text)
        .join(' ')
        .replace(/[^\p{L}]/gu, '');
      if (
        zone === 'head' &&
        restaurant === null &&
        row.role === null &&
        index < 4 &&
        letters.length >= 3
      ) {
        restaurant = tidyName(nameWords(row.head), true);
      }
      return;
    }

    const hasItems = parsed.some((line) => line.kind === 'item');
    if (row.role === 'subtotal' || row.role === 'total') {
      if (!hasItems) return;
      if (row.role === 'subtotal') printedSubtotalPaise = amount.paise;
      else {
        if (late.length > 0 && amount.paise !== printedTotalPaise) {
          printedSubtotalPaise = printedTotalPaise;
          parsed.push(...late);
        }
        late = [];
        printedTotalPaise = amount.paise;
        zone = 'after-total';
        return;
      }
      zone = 'charges';
      return;
    }
    const charge = chargeKind(row.role);
    if (charge) {
      if (!hasItems && charge !== 'other') return;
      if (zone === 'after-total') {
        late.push(lineFrom(row, charge, amount));
        return;
      }
      zone = 'charges';
      parsed.push(lineFrom(row, charge, amount));
      return;
    }
    if (zone === 'head' || zone === 'items') {
      zone = 'items';
      itemPaise ??= amount.decimals;
      parsed.push(lineFrom(row, 'item', amount, rateFirst));
    } else if (zone === 'charges' && priced) {
      parsed.push(lineFrom(row, 'item', amount, rateFirst));
    } else if (zone === 'charges') {
      parsed.push(lineFrom(row, 'other', amount));
    }
  });

  // Charges below the last total are usually a tax summary, already counted above. New kinds of
  // charge mean the total was a subtotal, with no grand total printed.
  // Outside India, prices already include VAT.
  const taxIncluded =
    foreignCurrency(lines) !== null &&
    checkTotal(parsedPaise(), printedTotalPaise).status === 'match';
  const extra = late.filter(
    (line) => !taxIncluded && line.amountPaise !== 0 && !parsed.some((p) => p.kind === line.kind),
  );
  if (extra.length > 0) {
    parsed.push(...extra);
    printedSubtotalPaise = printedTotalPaise;
    printedTotalPaise = null;
  }

  return { restaurant, lines: parsed, billedOn, printedSubtotalPaise, printedTotalPaise };
}
