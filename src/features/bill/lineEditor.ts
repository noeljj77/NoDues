import type { Assignment, BillLine, EditorLine, LineKind, Paise } from '../../domain/types.ts';
import type { DraftLine, UnfinishedLine } from '../../db/bills.ts';
import { unionBoxes } from '../../lib/bbox.ts';
import { newId } from '../../lib/ids.ts';
import { lineAmount } from '../../lib/lineAmount.ts';
import { formatInr, paiseToDecimal, parseRupees } from '../../lib/money.ts';
import { UNSURE } from '../../parser/index.ts';

export type ChargeKind = Exclude<LineKind, 'item'>;

export { lineAmount };
export type { EditorLine };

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

/**
 * Sorts the editor's lines into those to save and those still being typed. A saved line being
 * retyped keeps its last good version in the bill until the new one is finished.
 */
export function linesToSave(
  lines: readonly EditorLine[],
  stored: readonly BillLine[],
): { lines: DraftLine[]; unfinished: UnfinishedLine[] } {
  const saved = new Map(stored.map((l) => [l.id, l]));
  const out: DraftLine[] = [];
  const unfinished: UnfinishedLine[] = [];
  lines.forEach((line, index) => {
    if (isBlank(line)) return;
    if (lineProblems(line).length === 0) {
      out.push(...toDraftLines([line]));
      return;
    }
    unfinished.push({ index, line });
    const last = saved.get(line.id);
    if (last) out.push(last);
  });
  return { lines: out, unfinished };
}

/** Editor rows for a saved bill, with the lines that were still being typed back in place. */
export function withUnfinished(
  rows: readonly EditorLine[],
  unfinished: readonly UnfinishedLine[],
): EditorLine[] {
  const typing = new Set(unfinished.map(({ line }) => line.id));
  const out = rows.filter((row) => !typing.has(row.id));
  for (const { index, line } of unfinished) out.splice(index, 0, line);
  return out;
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

/** True for a scanned line the payer should look at against the photo. */
export function needsCheck(line: EditorLine): boolean {
  return line.origin?.source === 'ocr' && line.origin.confidence < UNSURE;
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

function priceAsTyped({ kind, qty, price, negative }: EditorLine): string {
  const text = price.trim();
  if (kind === 'item') return qty > 1 ? `${String(qty)} × ${text}` : text;
  return negative ? `-${text}` : text;
}

/** Whether the same people had both lines, in the same shares. */
export function sameEaters(
  assignments: readonly Assignment[],
  lineId: string,
  otherId: string,
): boolean {
  const eaters = (id: string) =>
    assignments
      .filter((a) => a.lineId === id && a.shares > 0)
      .map((a) => `${a.personId} ${String(a.shares)}`)
      .sort()
      .join();
  return eaters(lineId) === eaters(otherId);
}

/**
 * Joins a line with the next one in its list, for one dish the reader saw as two lines.
 * Names run together and amounts add up; an item becomes one of the combined price.
 * Returns the lines unchanged if there is nothing to join.
 *
 * Whoever had the first line still has the joined one, which is only right if the same people
 * had both. With `keepPeople` false the joined line is a new one that nobody has yet.
 */
export function joinWithNext(
  lines: readonly EditorLine[],
  id: string,
  keepPeople = true,
): EditorLine[] {
  const line = lines.find((l) => l.id === id);
  const next = nextInGroup(lines, id);
  if (!line || !next) return [...lines];
  const total = (lineAmount(line) ?? 0) + (lineAmount(next) ?? 0);
  const priced = [line, next].filter((l) => l.price.trim() !== '');
  // A price that can't be read stays as typed, so it shows as wrong instead of being left out.
  const typed =
    priced.length === 0 || priced.some((l) => lineAmount(l) === null)
      ? priced.map(priceAsTyped).join(' + ')
      : null;
  const joined: EditorLine = markChecked({
    ...line,
    id: keepPeople ? line.id : newId(),
    name: `${line.name.trim()} ${next.name.trim()}`.trim(),
    qty: 1,
    price: typed ?? paiseToDecimal(line.kind === 'item' ? total : Math.abs(total)),
    negative: typed === null ? line.kind !== 'item' && total < 0 : line.negative,
    origin: line.origin && {
      ...line.origin,
      bbox: unionBoxes([line.origin.bbox, next.origin?.bbox ?? null]),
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
