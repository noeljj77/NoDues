import type { BillLine, Id, Paise } from '../domain/types.ts';
import { formatDayMonth } from '../lib/dates.ts';
import { newId } from '../lib/ids.ts';
import type { OcrResult } from '../ocr/types.ts';
import type { ParsedBill } from '../parser/types.ts';
import type { SplitInput } from '../split/types.ts';
import {
  LOCAL_OWNER_ID,
  type AssignmentRecord,
  type BillLineRecord,
  type BillRecord,
  type BillStatus,
  type NoDuesDB,
  type PersonRecord,
  type PhotoRecord,
} from './schema.ts';

/** A person on one bill, in the order they were added. */
export interface BillPerson extends PersonRecord {
  position: number;
  paidAt: string | null;
}

export interface LoadedBill {
  bill: BillRecord;
  /** In bill order. */
  lines: BillLineRecord[];
  /** In the order added; the payer is first. */
  people: BillPerson[];
  assignments: AssignmentRecord[];
}

/** A line as the editor holds it: everything but the bill and position, which saving fills in. */
export type DraftLine = Omit<BillLine, 'billId' | 'position'>;

const nowIso = () => new Date().toISOString();

/** The phone's owner. Created on first use with no name or UPI ID. */
export async function getSelf(db: NoDuesDB): Promise<PersonRecord> {
  return db.transaction('rw', db.people, async () => {
    const existing = await db.people.filter((p) => p.isSelf).first();
    if (existing) return existing;
    const self: PersonRecord = {
      id: newId(),
      ownerId: LOCAL_OWNER_ID,
      name: '',
      upiId: null,
      isSelf: true,
      lastUsedAt: null,
    };
    await db.people.add(self);
    return self;
  });
}

export async function updateSelf(
  db: NoDuesDB,
  changes: Partial<Pick<PersonRecord, 'name' | 'upiId'>>,
): Promise<void> {
  const self = await getSelf(db);
  await db.people.update(self.id, changes);
}

/** "Barbeque Nation", or "Bill on 18 Dec" when there's no restaurant name. */
export function billTitle(bill: Pick<BillRecord, 'restaurant' | 'billedAt'>): string {
  return bill.restaurant?.trim() || `Bill on ${formatDayMonth(new Date(bill.billedAt))}`;
}

/** Starts an empty draft bill paid by the phone's owner, who is its first person. */
export async function createDraftBill(db: NoDuesDB, billedAt = new Date()): Promise<Id> {
  const self = await getSelf(db);
  const id = newId();
  const now = nowIso();
  await db.transaction('rw', db.bills, db.billPeople, async () => {
    await db.bills.add({
      id,
      ownerId: LOCAL_OWNER_ID,
      title: '',
      restaurant: null,
      billedAt: billedAt.toISOString(),
      payerPersonId: self.id,
      printedTotalPaise: null,
      status: 'draft',
      photoId: null,
      ocrEngine: null,
      createdAt: now,
      updatedAt: now,
    });
    await db.billPeople.add({ billId: id, personId: self.id, position: 0, paidAt: null });
  });
  return id;
}

/**
 * Starts a draft bill from a scanned photo, what the reader found on it, and the lines,
 * restaurant and printed total the parser made of that.
 */
export async function createScannedBill(
  db: NoDuesDB,
  photo: { blob: Blob; width: number; height: number },
  ocr: OcrResult,
  parsed: ParsedBill,
  billedAt = new Date(),
): Promise<Id> {
  const bytes = await photo.blob.arrayBuffer();
  const billId = await createDraftBill(db, billedAt);
  const photoId = newId();
  await db.transaction('rw', db.bills, db.photos, db.billLines, async () => {
    await db.photos.add({
      id: photoId,
      billId,
      bytes,
      type: photo.blob.type || 'image/jpeg',
      width: photo.width,
      height: photo.height,
      ocr,
      createdAt: nowIso(),
    });
    await db.billLines.bulkAdd(
      parsed.lines.map(
        ({ kind, name, qty, unitPaise, amountPaise, confidence, bbox }, position) => ({
          id: newId(),
          billId,
          position,
          kind,
          name,
          qty,
          unitPaise,
          amountPaise,
          confidence,
          bbox,
          source: 'ocr' as const,
        }),
      ),
    );
    await db.bills.update(billId, {
      photoId,
      ocrEngine: ocr.engine,
      restaurant: parsed.restaurant,
      title: parsed.restaurant ?? '',
      printedTotalPaise: parsed.printedTotalPaise,
      updatedAt: nowIso(),
    });
  });
  return billId;
}

/** The bill's photo, if it was scanned. */
export async function billPhoto(db: NoDuesDB, bill: BillRecord): Promise<PhotoRecord | null> {
  return bill.photoId ? ((await db.photos.get(bill.photoId)) ?? null) : null;
}

export async function loadBill(db: NoDuesDB, billId: Id): Promise<LoadedBill | undefined> {
  return db.transaction(
    'r',
    [db.bills, db.billLines, db.billPeople, db.people, db.assignments],
    async () => {
      const bill = await db.bills.get(billId);
      if (!bill) return undefined;
      const [lines, billPeople, assignments] = await Promise.all([
        db.billLines.where('billId').equals(billId).sortBy('position'),
        db.billPeople.where('billId').equals(billId).sortBy('position'),
        db.assignments.where('billId').equals(billId).toArray(),
      ]);
      const persons = await db.people.bulkGet(billPeople.map((bp) => bp.personId));
      const people: BillPerson[] = [];
      billPeople.forEach((bp, i) => {
        const person = persons[i];
        if (person) people.push({ ...person, position: bp.position, paidAt: bp.paidAt });
      });
      return { bill, lines, people, assignments };
    },
  );
}

async function touch(db: NoDuesDB, billId: Id): Promise<void> {
  await db.bills.update(billId, { updatedAt: nowIso() });
}

export async function saveBillDetails(
  db: NoDuesDB,
  billId: Id,
  details: { restaurant: string | null; billedAt: string; printedTotalPaise?: Paise | null },
): Promise<void> {
  const restaurant = details.restaurant?.trim() || null;
  await db.bills.update(billId, {
    restaurant,
    title: restaurant ?? '',
    billedAt: details.billedAt,
    ...(details.printedTotalPaise !== undefined && {
      printedTotalPaise: details.printedTotalPaise,
    }),
    updatedAt: nowIso(),
  });
}

/**
 * Replaces a bill's lines with `lines`, in that order. Assignments of lines that
 * were removed, or that stopped being items, are deleted with them.
 */
export async function saveLines(db: NoDuesDB, billId: Id, lines: readonly DraftLine[]) {
  await db.transaction('rw', db.bills, db.billLines, db.assignments, async () => {
    const keep = new Set(lines.filter((l) => l.kind === 'item').map((l) => l.id));
    const stale = await db.billLines.where('billId').equals(billId).primaryKeys();
    await db.billLines.bulkDelete(stale.filter((id) => !lines.some((l) => l.id === id)));
    await db.billLines.bulkPut(lines.map((l, position) => ({ ...l, billId, position })));
    await db.assignments
      .where('billId')
      .equals(billId)
      .filter((a) => !keep.has(a.lineId))
      .delete();
    await touch(db, billId);
  });
}

/**
 * Adds someone to a bill and returns their id. A saved friend with the same
 * name (ignoring case and spaces) is reused, so their UPI ID and history carry over.
 */
export async function addPersonToBill(db: NoDuesDB, billId: Id, name: string): Promise<Id> {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean === '') throw new Error('A name is needed.');
  return db.transaction('rw', db.bills, db.people, db.billPeople, async () => {
    const key = clean.toLowerCase();
    const saved = await db.people
      .filter((p) => !p.isSelf && p.name.trim().toLowerCase() === key)
      .first();
    const onBill = await db.billPeople.where('billId').equals(billId).toArray();
    if (saved && onBill.some((bp) => bp.personId === saved.id)) return saved.id;

    const personId = saved?.id ?? newId();
    if (saved) {
      await db.people.update(saved.id, { lastUsedAt: nowIso() });
    } else {
      await db.people.add({
        id: personId,
        ownerId: LOCAL_OWNER_ID,
        name: clean,
        upiId: null,
        isSelf: false,
        lastUsedAt: nowIso(),
      });
    }
    const position = Math.max(-1, ...onBill.map((bp) => bp.position)) + 1;
    await db.billPeople.add({ billId, personId, position, paidAt: null });
    await touch(db, billId);
    return personId;
  });
}

/** Takes someone off a bill, with their assignments. The payer can't be removed. */
export async function removePersonFromBill(db: NoDuesDB, billId: Id, personId: Id) {
  await db.transaction('rw', db.bills, db.billPeople, db.assignments, async () => {
    const bill = await db.bills.get(billId);
    if (bill?.payerPersonId === personId) throw new Error('The payer can’t be removed.');
    await db.billPeople.delete([billId, personId]);
    await db.assignments
      .where('billId')
      .equals(billId)
      .filter((a) => a.personId === personId)
      .delete();
    await touch(db, billId);
  });
}

/** Sets one person's shares of an item. Zero takes them off it. */
export async function setShares(
  db: NoDuesDB,
  billId: Id,
  lineId: Id,
  personId: Id,
  shares: number,
): Promise<void> {
  if (!Number.isSafeInteger(shares) || shares < 0) throw new RangeError('Shares must be whole.');
  await db.transaction('rw', db.bills, db.assignments, async () => {
    if (shares === 0) await db.assignments.delete([lineId, personId]);
    else await db.assignments.put({ billId, lineId, personId, shares });
    await touch(db, billId);
  });
}

/**
 * Changes one person's shares of an item by `delta`, from what's stored, kept
 * between 0 and `max`. Quick repeated taps each count, even before the screen
 * has caught up with the previous one.
 */
export async function adjustShares(
  db: NoDuesDB,
  billId: Id,
  lineId: Id,
  personId: Id,
  delta: number,
  max = 99,
): Promise<void> {
  await db.transaction('rw', db.bills, db.assignments, async () => {
    const current = (await db.assignments.get([lineId, personId]))?.shares ?? 0;
    const shares = Math.min(max, Math.max(0, current + delta));
    if (shares === 0) await db.assignments.delete([lineId, personId]);
    else await db.assignments.put({ billId, lineId, personId, shares });
    await touch(db, billId);
  });
}

/** Gives an item to exactly these people, one share each. */
export async function setLineAssignees(
  db: NoDuesDB,
  billId: Id,
  lineId: Id,
  personIds: readonly Id[],
): Promise<void> {
  await db.transaction('rw', db.bills, db.assignments, async () => {
    await db.assignments.where('lineId').equals(lineId).delete();
    await db.assignments.bulkPut(
      personIds.map((personId) => ({ billId, lineId, personId, shares: 1 })),
    );
    await touch(db, billId);
  });
}

export async function setBillStatus(db: NoDuesDB, billId: Id, status: BillStatus) {
  await db.bills.update(billId, { status, updatedAt: nowIso() });
}

export async function deleteBill(db: NoDuesDB, billId: Id): Promise<void> {
  await db.transaction(
    'rw',
    [db.bills, db.billLines, db.billPeople, db.assignments, db.photos],
    async () => {
      await db.billLines.where('billId').equals(billId).delete();
      await db.billPeople.where('billId').equals(billId).delete();
      await db.assignments.where('billId').equals(billId).delete();
      await db.photos.where('billId').equals(billId).delete();
      await db.bills.delete(billId);
    },
  );
}

/** A draft nobody typed into or scanned: no photo, no lines and nobody but the payer. */
async function isEmptyDraft(db: NoDuesDB, bill: BillRecord): Promise<boolean> {
  if (bill.status !== 'draft' || bill.photoId !== null) return false;
  const [lines, people] = await Promise.all([
    db.billLines.where('billId').equals(bill.id).count(),
    db.billPeople.where('billId').equals(bill.id).count(),
  ]);
  return lines === 0 && people <= 1;
}

/**
 * Deletes drafts that were started and left empty, except `keepId`. Called from
 * the Bills tab, which is never open while a draft is being edited.
 */
export async function purgeEmptyDrafts(db: NoDuesDB, keepId?: Id): Promise<number> {
  const drafts = await db.bills.where('status').equals('draft').toArray();
  let removed = 0;
  for (const bill of drafts) {
    if (bill.id !== keepId && (await isEmptyDraft(db, bill))) {
      await deleteBill(db, bill.id);
      removed++;
    }
  }
  return removed;
}

/** Friends saved from earlier bills, most recently used first. */
export async function savedFriends(db: NoDuesDB): Promise<PersonRecord[]> {
  const people = await db.people.filter((p) => !p.isSelf).toArray();
  return people.sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''));
}

export interface BillSummary {
  bill: BillRecord;
  totalPaise: Paise;
  peopleCount: number;
}

/** Bills not yet settled, most recently changed first. */
export async function listOpenBills(db: NoDuesDB): Promise<BillSummary[]> {
  return db.transaction('r', db.bills, db.billLines, db.billPeople, async () => {
    const bills = await db.bills.where('status').notEqual('settled').toArray();
    bills.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const summaries = await Promise.all(
      bills.map(async (bill) => {
        const [lines, peopleCount] = await Promise.all([
          db.billLines.where('billId').equals(bill.id).toArray(),
          db.billPeople.where('billId').equals(bill.id).count(),
        ]);
        return {
          bill,
          totalPaise: lines.reduce((s, l) => s + l.amountPaise, 0),
          peopleCount,
          lineCount: lines.length,
        };
      }),
    );
    // Drafts left empty aren't bills yet.
    return summaries
      .filter(
        (s) =>
          !(
            s.bill.status === 'draft' &&
            s.bill.photoId === null &&
            s.lineCount === 0 &&
            s.peopleCount <= 1
          ),
      )
      .map(({ bill, totalPaise, peopleCount }) => ({ bill, totalPaise, peopleCount }));
  });
}

/** The split engine's input for a loaded bill. */
export function toSplitInput({ lines, people, assignments }: LoadedBill): SplitInput {
  return {
    people: people.map((p) => ({ id: p.id })),
    lines: lines.map(({ id, kind, name, amountPaise }) => ({ id, kind, name, amountPaise })),
    assignments: assignments.map(({ lineId, personId, shares }) => ({ lineId, personId, shares })),
  };
}
