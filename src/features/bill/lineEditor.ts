import type { BillLine, LineKind, Paise } from '../../domain/types.ts';
import type { DraftLine } from '../../db/bills.ts';
import { newId } from '../../lib/ids.ts';
import { paiseToDecimal, parseRupees } from '../../lib/money.ts';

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
