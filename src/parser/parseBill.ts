import type { BBox, LineKind, Paise } from '../domain/types.ts';
import { hasDate, roleOf, type LineRole } from './keywords.ts';
import { isQuantity, readNumber, type BillNumber } from './numbers.ts';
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

function rowOf(line: ReadLine): Row {
  const tokens = tokensOf(line).filter((token) => !isPunctuation(token) || token.separator);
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

function union(boxes: readonly (BBox | null)[]): BBox | null {
  const present = boxes.filter((box): box is BBox => box !== null);
  if (present.length === 0) return null;
  const x = Math.min(...present.map((b) => b.x));
  const y = Math.min(...present.map((b) => b.y));
  const right = Math.max(...present.map((b) => b.x + b.w));
  const bottom = Math.max(...present.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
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
 * is flagged rather than guessed at.
 */
function itemNumbers(row: Row, amount: BillNumber): ItemNumbers {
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
    if (q && isQuantity(q)) qty = q.paise / 100;
    unit = r?.paise ?? null;
  } else if (numbers.length === 2) {
    const [n1] = numbers;
    if (n1 && isQuantity(n1) && n1.paise !== amount.paise) qty = n1.paise / 100;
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

function lineFrom(row: Row, kind: LineKind, amount: BillNumber): ParsedLine {
  const flags: LineFlag[] = [];
  let qty = 1;
  let unitPaise: Paise | null = null;
  let amountPaise = amount.paise;
  let nameTokens: Token[];
  let numberTokens: Token[];

  if (kind === 'item') {
    const numbers = itemNumbers(row, amount);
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
    bbox: union(row.lines.map((line) => line.bbox)),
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

const chargeKinds = new Set<LineRole>(['tax', 'service', 'discount', 'roundoff', 'other']);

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
  rows = joinWrapped(rows, decimalBill);

  let restaurant: string | null = null;
  let zone: 'head' | 'items' | 'charges' | 'after-total' = 'head';
  let printedSubtotalPaise: Paise | null = null;
  let printedTotalPaise: Paise | null = null;
  const parsed: ParsedLine[] = [];
  // Whether the first item's amount had paise. Some bills print items in whole rupees and
  // only the taxes with paise, so whole numbers are refused only above the items, or when
  // the items themselves have paise.
  let itemPaise: boolean | null = null;

  rows.forEach((row, index) => {
    if (row.role === 'columns') {
      if (zone === 'head') zone = 'items';
      return;
    }
    if (row.role === 'noise' || row.date) return;
    // Above the items a lone whole number is a pincode or table number; "Lassi 3 180" is not.
    const loneNumber = numbersOf(row.tail).length < 2;
    const amount = amountOf(
      row,
      decimalBill && (zone === 'head' ? loneNumber : itemPaise !== false),
    );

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
        restaurant = tidyName(
          row.head.map((token) => token.text),
          true,
        );
      }
      return;
    }

    const hasItems = parsed.some((line) => line.kind === 'item');
    if (row.role === 'subtotal' || row.role === 'total') {
      if (!hasItems) return;
      if (row.role === 'subtotal') printedSubtotalPaise = amount.paise;
      else {
        printedTotalPaise = amount.paise;
        zone = 'after-total';
        return;
      }
      zone = 'charges';
      return;
    }
    if (row.role !== null && chargeKinds.has(row.role)) {
      if (!hasItems && row.role !== 'other') return;
      if (zone === 'after-total') {
        // Charges after a total mean that total was a subtotal; the real one comes later.
        printedSubtotalPaise = printedTotalPaise;
        printedTotalPaise = null;
      }
      zone = 'charges';
      parsed.push(lineFrom(row, row.role, amount));
      return;
    }
    if (zone === 'head' || zone === 'items') {
      zone = 'items';
      itemPaise ??= amount.decimals;
      parsed.push(lineFrom(row, 'item', amount));
    } else if (zone === 'charges') {
      parsed.push(lineFrom(row, 'other', amount));
    }
  });

  return { restaurant, lines: parsed, printedSubtotalPaise, printedTotalPaise };
}
