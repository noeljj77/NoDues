import type { BBox, BillLine, LineKind, Paise } from '../../domain/types.ts';
import type { DraftLine } from '../../db/bills.ts';
import { newId } from '../../lib/ids.ts';
import { formatInr, paiseToDecimal, parseRupees } from '../../lib/money.ts';

export type ChargeKind = Exclude<LineKind, 'item'>;

/**
 * A line as the editor holds it, with the price exactly as typed. For an item the
 * price is per unit; for a charge it's the amount. A discount is typed without a
 * minus and always subtracts; a round-off subtracts when `negative` is set.
 */
export interface EditorLine {
  id: string;
  kind: LineKind;
  name: string;
  qty: number;
  price: string;
  negative: boolean;
  /** Kept from a scanned line so editing doesn't lose where it came from. */
  origin?: Pick<BillLine, 'confidence' | 'bbox' | 'source'>;
}

export const MAX_QTY = 99;

export const chargeLabels: Record<ChargeKind, string> = {
  tax: 'Tax',
  service: 'Service charge',
  discount: 'Discount',
  roundoff: 'Round-off',
  other: 'Other charge',
};

export function blankItem(): EditorLine {
  return { id: newId(), kind: 'item', name: '', qty: 1, price: '', negative: false };
}

export function blankCharge(kind: ChargeKind): EditorLine {
  return {
    id: newId(),
    kind,
    name: kind === 'tax' ? 'GST' : chargeLabels[kind],
    qty: 1,
    price: '',
    negative: kind === 'discount',
  };
}

/** An item row nobody has typed into yet. Ignored when saving and checking. */
export function isBlank(line: EditorLine): boolean {
  return line.kind === 'item' && line.name.trim() === '' && line.price.trim() === '';
}

/** The line's signed amount in paise, or null while what's typed isn't a valid price. */
export function lineAmount(line: EditorLine): Paise | null {
  const price = parseRupees(line.price);
  if (price === null) return null;
  if (line.kind === 'item') return price * line.qty;
  return line.negative && price !== 0 ? -price : price;
}

export type LineProblem = 'name' | 'price';

export function lineProblems(line: EditorLine): LineProblem[] {
  if (isBlank(line)) return [];
  const problems: LineProblem[] = [];
  if (line.name.trim() === '') problems.push('name');
  if (lineAmount(line) === null) problems.push('price');
  return problems;
}

export interface EditorCheck {
  ok: boolean;
  totalPaise: Paise;
  itemCount: number;
  /** A short sentence for the footer when `ok` is false. */
  message: string | null;
}

export function checkLines(lines: readonly EditorLine[]): EditorCheck {
  const used = lines.filter((l) => !isBlank(l));
  const itemCount = used.filter((l) => l.kind === 'item').length;
  const totalPaise = used.reduce((sum, l) => sum + (lineAmount(l) ?? 0), 0);
  const problems = used.flatMap(lineProblems);

  let message: string | null = null;
  if (itemCount === 0) message = 'Add at least one item.';
  else if (problems.includes('name')) message = 'Give every item a name.';
  else if (problems.includes('price')) message = 'Check the prices marked in red.';
  else if (totalPaise < 0) message = 'The discount is bigger than the bill.';
  return { ok: message === null, totalPaise, itemCount, message };
}

/** The lines to save. Only call when `checkLines` is ok. */
export function toDraftLines(lines: readonly EditorLine[]): DraftLine[] {
  return lines
    .filter((l) => !isBlank(l))
    .map((l) => {
      const amountPaise = lineAmount(l) ?? 0;
      const unitPaise = l.kind === 'item' ? parseRupees(l.price) : null;
      return {
        id: l.id,
        kind: l.kind,
        name: l.name.trim().replace(/\s+/g, ' '),
        qty: l.kind === 'item' ? l.qty : 1,
        unitPaise,
        amountPaise,
        ...(l.origin ?? { confidence: 1, bbox: null, source: 'manual' as const }),
      };
    });
}

/** Saved lines back into editor rows. */
export function fromBillLines(lines: readonly BillLine[]): EditorLine[] {
  return lines.map((l) => {
    const origin = { confidence: l.confidence, bbox: l.bbox, source: l.source };
    if (l.kind === 'item') {
      const qty = Math.min(Math.max(1, l.qty), MAX_QTY);
      // A scanned line may have no unit price, or one that doesn't divide evenly:
      // then edit it as a single line of the whole amount so nothing changes.
      const unit = l.unitPaise ?? l.amountPaise / qty;
      const exact = Number.isInteger(unit) && unit * qty === l.amountPaise;
      return {
        id: l.id,
        kind: 'item',
        name: l.name,
        qty: exact ? qty : 1,
        price: paiseToDecimal(exact ? unit : l.amountPaise),
        negative: false,
        origin,
      };
    }
    return {
      id: l.id,
      kind: l.kind,
      name: l.name,
      qty: 1,
      price: paiseToDecimal(Math.abs(l.amountPaise)),
      negative: l.amountPaise < 0 || l.kind === 'discount',
      origin,
    };
  });
}

/** Below this confidence a scanned line is marked for the payer to check. */
export const CHECK_BELOW = 0.8;

/** True for a scanned line the payer should look at against the photo. */
export function needsCheck(line: EditorLine): boolean {
  return line.origin?.source === 'ocr' && line.origin.confidence < CHECK_BELOW;
}

/** The line once the payer has looked at it or changed it: no longer marked to check. */
export function markChecked(line: EditorLine): EditorLine {
  return line.origin ? { ...line, origin: { ...line.origin, confidence: 1 } } : line;
}

/**
 * Why a scanned line is marked, when its own numbers say so: the printed quantity and rate
 * don't make the printed amount.
 */
export function scanNote(line: BillLine): string | null {
  if (line.source !== 'ocr' || line.kind !== 'item' || line.unitPaise === null) return null;
  if (line.unitPaise * line.qty === line.amountPaise) return null;
  return `The bill shows ${String(line.qty)} × ${formatInr(line.unitPaise)} for ${formatInr(line.amountPaise)}. Check the quantity and price.`;
}

const sameGroup = (a: EditorLine, b: EditorLine) => (a.kind === 'item') === (b.kind === 'item');

/** The next line in the same list (items, or tax and charges), if there is one. */
export function nextInGroup(lines: readonly EditorLine[], id: string): EditorLine | undefined {
  const at = lines.findIndex((l) => l.id === id);
  const line = lines[at];
  return line ? lines.slice(at + 1).find((l) => sameGroup(l, line)) : undefined;
}

/**
 * Joins a line with the next one in its list, for one dish the reader saw as two lines.
 * Names run together and amounts add up; an item becomes one of the combined price.
 * Returns the lines unchanged if there is nothing to join.
 */
export function joinWithNext(lines: readonly EditorLine[], id: string): EditorLine[] {
  const line = lines.find((l) => l.id === id);
  const next = nextInGroup(lines, id);
  if (!line || !next) return [...lines];
  const a = lineAmount(line) ?? 0;
  const b = lineAmount(next) ?? 0;
  const total = a + b;
  const joined: EditorLine = markChecked({
    ...line,
    name: `${line.name.trim()} ${next.name.trim()}`.trim(),
    qty: 1,
    price: paiseToDecimal(line.kind === 'item' ? total : Math.abs(total)),
    negative: line.kind !== 'item' && total < 0,
    origin: line.origin && {
      ...line.origin,
      bbox: unionBox(line.origin.bbox, next.origin?.bbox ?? null),
    },
  });
  return lines.filter((l) => l.id !== next.id).map((l) => (l.id === id ? joined : l));
}

/**
 * Splits off a new, empty line under this one, of the same kind, for two dishes the reader
 * saw as one line. Returns the lines and the new line's id.
 */
export function splitLine(
  lines: readonly EditorLine[],
  id: string,
): { lines: EditorLine[]; newId: string } {
  const at = lines.findIndex((l) => l.id === id);
  const line = lines[at];
  if (!line) return { lines: [...lines], newId: '' };
  const fresh = line.kind === 'item' ? blankItem() : blankCharge(line.kind);
  return {
    lines: [...lines.slice(0, at + 1), fresh, ...lines.slice(at + 1)],
    newId: fresh.id,
  };
}

function unionBox(a: BBox | null, b: BBox | null): BBox | null {
  if (!a || !b) return a ?? b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}
