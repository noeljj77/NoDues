import {
  editTables,
  loadBill,
  saveBillDetails,
  saveLines,
  saveUnfinished,
  tidyName,
  type LoadedBill,
} from '../../db/bills.ts';
import type { NoDuesDB } from '../../db/schema.ts';
import type { EditorLine, Id, Paise } from '../../domain/types.ts';
import { paiseToDecimal, parseRupees } from '../../lib/money.ts';
import { blankItem, fromBillLines, isBlank, linesToSave, withUnfinished } from './lineEditor.ts';

/** What the items screen edits, as shown in its fields. */
export interface BillFields {
  lines: EditorLine[];
  restaurant: string;
  /** yyyy-mm-dd. */
  date: string;
  /** The grand total printed on the bill, as typed, in rupees. Empty if not known. */
  printedTotal: string;
}

/** The fields with any edits, and what was saved when those edits began. */
export interface BillEdits extends BillFields {
  base: BillFields;
}

/** yyyy-mm-dd in the phone's time zone, for a date input. */
function toDateInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The picked day, keeping the original time of day. */
function fromDateInput(value: string, originalIso: string): string {
  const [y, m, d] = value.split('-').map(Number);
  const original = new Date(originalIso);
  if (!y || !m || !d) return originalIso;
  return new Date(y, m - 1, d, original.getHours(), original.getMinutes()).toISOString();
}

/** The printed total as paise: null when left empty, undefined while what's typed isn't valid. */
export function printedTotalOf({ printedTotal }: BillFields): Paise | null | undefined {
  if (printedTotal.trim() === '') return null;
  return parseRupees(printedTotal) ?? undefined;
}

function savedFields({ bill, lines, unfinished }: LoadedBill): BillFields {
  const total = bill.printedTotalPaise;
  return {
    lines: withUnfinished(fromBillLines(lines), unfinished ?? []),
    restaurant: bill.restaurant ?? '',
    date: toDateInput(bill.billedAt),
    printedTotal: total === null ? '' : paiseToDecimal(total),
  };
}

/** A saved bill, ready to edit, with an empty item to type into if it has none. */
export function startEdits(loaded: LoadedBill): BillEdits {
  const base = savedFields(loaded);
  const hasItem = base.lines.some((l) => l.kind === 'item');
  return { ...base, lines: hasItem ? base.lines : [blankItem(), ...base.lines], base };
}

/** "300" and "300.00" are the same amount. Text that isn't an amount has to match as typed. */
function sameMoney(a: string, b: string): boolean {
  const [x, y] = [parseRupees(a), parseRupees(b)];
  return x === null || y === null ? a.trim() === b.trim() : x === y;
}

const sureness = (line: EditorLine) => line.origin?.confidence ?? 1;

const sameLine = (a: EditorLine, b: EditorLine) =>
  a.id === b.id &&
  a.kind === b.kind &&
  a.qty === b.qty &&
  a.negative === b.negative &&
  tidyName(a.name) === tidyName(b.name) &&
  sameMoney(a.price, b.price) &&
  sureness(a) === sureness(b);

/** One value from two sets of edits: mine if I changed it, otherwise theirs if they did. */
function pick<T>(base: T, mine: T, theirs: T, same: (a: T, b: T) => boolean): T {
  if (!same(mine, base)) return mine;
  return same(theirs, base) ? mine : theirs;
}

const sameText = (a: string, b: string) => a.trim() === b.trim();

/**
 * Puts together two sets of edits that both began from `base`. Whatever was changed in `mine`
 * wins; everything else follows `theirs`.
 */
export function mergeFields(base: BillFields, mine: BillFields, theirs: BillFields): BillFields {
  const [was, now] = [base, theirs].map((f) => new Map(f.lines.map((l) => [l.id, l])));
  const lines = mine.lines.flatMap((line) => {
    const before = was?.get(line.id);
    // A new line, or an empty one: those are never saved, so theirs can't have it.
    if (!before || isBlank(line)) return [line];
    const after = now?.get(line.id);
    if (!after) return sameLine(line, before) ? [] : [line];
    return [pick(before, line, after, sameLine)];
  });
  const here = new Set(mine.lines.map((l) => l.id));
  theirs.lines.forEach((line, index) => {
    // One that was in the base but isn't here was deleted here.
    if (!here.has(line.id) && !was?.has(line.id)) lines.splice(index, 0, line);
  });
  return {
    lines,
    restaurant: pick(base.restaurant, mine.restaurant, theirs.restaurant, sameText),
    date: pick(base.date, mine.date, theirs.date, sameText),
    // A total that can't be read is never saved, so it stays as typed.
    printedTotal:
      printedTotalOf(mine) === undefined
        ? mine.printedTotal
        : pick(base.printedTotal, mine.printedTotal, theirs.printedTotal, sameMoney),
  };
}

/** Whether saving `fields` over `saved` would change nothing. */
function nothingToSave(fields: BillFields, saved: BillFields): boolean {
  const lines = fields.lines.filter((l) => !isBlank(l));
  return (
    lines.length === saved.lines.length &&
    lines.every((l, i) => {
      const other = saved.lines[i];
      return other !== undefined && sameLine(l, other);
    }) &&
    sameText(fields.restaurant, saved.restaurant) &&
    fields.date === saved.date &&
    (printedTotalOf(fields) === undefined || sameMoney(fields.printedTotal, saved.printedTotal))
  );
}

/**
 * Saves edits to a bill, keeping what another tab or phone has changed on it since they began.
 * Returns the bill's fields as they are now saved, or null if the bill has been deleted.
 */
export async function saveEdits(
  db: NoDuesDB,
  billId: Id,
  edits: BillEdits,
): Promise<BillFields | null> {
  // One transaction, so the screen's live query wakes once per save.
  return db.transaction('rw', [...editTables(db), db.settings], async () => {
    const loaded = await loadBill(db, billId);
    if (!loaded) return null;
    const saved = savedFields(loaded);
    const merged = mergeFields(edits.base, edits, saved);
    if (nothingToSave(merged, saved)) return saved;
    const { billedAt } = loaded.bill;
    await saveBillDetails(db, billId, {
      restaurant: merged.restaurant,
      billedAt: merged.date === saved.date ? billedAt : fromDateInput(merged.date, billedAt),
      printedTotalPaise: printedTotalOf(merged),
    });
    const { lines, unfinished } = linesToSave(merged.lines, loaded.lines);
    await saveLines(db, billId, lines);
    await saveUnfinished(db, billId, unfinished);
    const after = await loadBill(db, billId);
    return after ? savedFields(after) : null;
  });
}

/**
 * The screen's fields once `sent` has been saved as `saved`: anything typed while it was saving
 * stays, and changes from elsewhere appear.
 */
export function afterSaving(now: BillEdits, sent: BillEdits, saved: BillFields): BillEdits {
  return { ...mergeFields(sent, now, saved), base: saved };
}

/**
 * Holds one screen's edits and saves them one save at a time, each with the latest edits. Saves
 * that overlapped would take this screen's own changes for someone else's.
 */
export class BillEditor {
  edits: BillEdits;
  /** Whether anything has been changed since the last save began. */
  unsaved = false;
  private last: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly db: NoDuesDB,
    private readonly billId: Id,
    loaded: LoadedBill,
  ) {
    this.edits = startEdits(loaded);
  }

  /** Calls `listener` whenever the edits change. Returns a function that stops it. */
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly current = () => this.edits;

  private show(edits: BillEdits): void {
    this.edits = edits;
    this.listeners.forEach((listener) => {
      listener();
    });
  }

  change(update: (edits: BillEdits) => BillEdits): void {
    this.unsaved = true;
    this.show(update(this.edits));
  }

  /** Saves what has been typed so far, and picks up changes from other tabs. */
  save(): Promise<void> {
    const saving = this.last.then(async () => {
      const sent = this.edits;
      this.unsaved = false;
      const saved = await saveEdits(this.db, this.billId, sent);
      if (!saved) return;
      this.show(afterSaving(this.edits, sent, saved));
    });
    // One failed save mustn't stop the ones after it.
    this.last = saving.catch(() => {
      this.unsaved = true;
    });
    return saving;
  }
}
