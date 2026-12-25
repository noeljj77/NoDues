import type { BillLine, EditorLine, Id, Paise } from '../domain/types.ts';
import { formatDayMonth } from '../lib/dates.ts';
import { newId } from '../lib/ids.ts';
import { lineAmount } from '../lib/lineAmount.ts';
import type { OcrResult } from '../ocr/types.ts';
import type { ParsedBill } from '../parser/types.ts';
import { splitBill } from '../split/splitBill.ts';
import { SplitError, type SplitInput } from '../split/types.ts';
import {
  currentOwnerId,
  type AssignmentRecord,
  type BillLineRecord,
  type BillPersonRecord,
  type BillRecord,
  type BillStatus,
  type NoDuesDB,
  type PaidDetails,
  type PersonRecord,
  type PhotoRecord,
} from './schema.ts';

/** A person on one bill, in the order they were added. */
export interface BillPerson extends PersonRecord {
  position: number;
  paidAt: string | null;
  paidPaise?: Paise | null;
}

/** A line that can't be saved yet, such as one with no price, and its place in the editor. */
export interface UnfinishedLine {
  index: number;
  line: EditorLine;
}

export interface LoadedBill {
  bill: BillRecord;
  /** In bill order. */
  lines: BillLineRecord[];
  /** In the order added; the payer is first. */
  people: BillPerson[];
  assignments: AssignmentRecord[];
  /** Lines still being typed. They stay on this phone and aren't part of the bill's total. */
  unfinished?: UnfinishedLine[];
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
      ownerId: currentOwnerId(),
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
      ownerId: currentOwnerId(),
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
/**
 * When the meal was, from the date printed on the bill. A date in the future or over a year old
 * is more likely misread, so the scan's own time is used instead.
 */
function mealTime(billedOn: string | null, scannedAt: Date): Date {
  if (billedOn === null) return scannedAt;
  const noon = new Date(`${billedOn}T12:00:00`);
  const daysAgo = Math.round((scannedAt.getTime() - noon.getTime()) / 86_400_000);
  if (noon.toDateString() === scannedAt.toDateString()) return scannedAt;
  return noon < scannedAt && daysAgo <= 366 ? noon : scannedAt;
}

export async function createScannedBill(
  db: NoDuesDB,
  photo: { blob: Blob; width: number; height: number },
  ocr: OcrResult,
  parsed: ParsedBill,
  scannedAt = new Date(),
): Promise<Id> {
  const bytes = await photo.blob.arrayBuffer();
  const billId = await createDraftBill(db, mealTime(parsed.billedOn, scannedAt));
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

export async function loadBill(db: NoDuesDB, billId: Id): Promise<LoadedBill | undefined> {
  return db.transaction('r', [...editTables(db), db.settings], async () => {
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
      if (!person) return;
      const { position, paidAt, paidPaise } = bp;
      people.push({ ...person, position, paidAt, ...(paidPaise != null && { paidPaise }) });
    });
    const unfinished = await loadUnfinished(db, billId);
    return { bill, lines, people, assignments, ...(unfinished.length > 0 && { unfinished }) };
  });
}

/** The tables an edit to a bill reads or writes, including the check that it's still settled. */
export const editTables = (db: NoDuesDB) => [
  db.bills,
  db.billLines,
  db.billPeople,
  db.assignments,
  db.people,
];

const unfinishedKey = (billId: Id) => `unfinished.${billId}`;

/** The lines still being typed on a bill. */
export async function loadUnfinished(db: NoDuesDB, billId: Id): Promise<UnfinishedLine[]> {
  return ((await db.settings.get(unfinishedKey(billId)))?.value ?? []) as UnfinishedLine[];
}

/** Keeps the lines still being typed, so leaving the screen doesn't lose them. */
export async function saveUnfinished(
  db: NoDuesDB,
  billId: Id,
  lines: readonly UnfinishedLine[],
): Promise<void> {
  if (lines.length === 0) await db.settings.delete(unfinishedKey(billId));
  else await db.settings.put({ key: unfinishedKey(billId), value: lines });
}

/** What someone still has to pay of their share, allowing for the bill changing after they paid. */
export function stillOwes(
  sharePaise: Paise,
  { paidAt, paidPaise }: Pick<BillPersonRecord, 'paidAt' | 'paidPaise'>,
): Paise {
  return paidAt === null ? sharePaise : Math.max(0, sharePaise - (paidPaise ?? sharePaise));
}

/** Each person's share by id, or null while the bill can't be split. */
function sharesOwed(loaded: LoadedBill): Map<Id, Paise> | null {
  try {
    const { people } = splitBill(toSplitInput(loaded));
    return new Map(people.map((p) => [p.personId, p.totalPaise]));
  } catch (error) {
    if (error instanceof SplitError) return null;
    throw error;
  }
}

/**
 * Sets whether a bill is settled from what's on it: settled when everyone with something to pay
 * has paid all of it, or nobody has anything to pay. Drafts are left alone.
 */
export async function refreshStatus(db: NoDuesDB, billId: Id): Promise<BillStatus | undefined> {
  const loaded = await loadBill(db, billId);
  if (!loaded) return undefined;
  const { bill, people } = loaded;
  if (bill.status === 'draft') return bill.status;
  const shares = sharesOwed(loaded);
  const settled =
    shares !== null &&
    loaded.lines.length > 0 &&
    people.every((p) => p.id === bill.payerPersonId || stillOwes(shares.get(p.id) ?? 0, p) === 0);
  const status: BillStatus = settled ? 'settled' : 'sent';
  if (status !== bill.status) await db.bills.update(billId, { status });
  return status;
}

/**
 * Settles shared bills with nothing left to pay. Bills where nobody owed anything used to wait
 * forever, so this moves any still waiting to History. Called from the Bills tab.
 */
export async function settleFinishedBills(db: NoDuesDB): Promise<void> {
  for (const id of await db.bills.where('status').equals('sent').primaryKeys()) {
    await db.transaction('rw', [...editTables(db), db.settings], () => refreshStatus(db, id));
  }
}

/** Marks a bill as changed. A change can leave someone owing again, or no one. */
async function touch(db: NoDuesDB, billId: Id): Promise<void> {
  await db.bills.update(billId, { updatedAt: nowIso() });
  await refreshStatus(db, billId);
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
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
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

/** A name as stored: trimmed, with single spaces. */
export const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** What makes two names the same person: case and spacing don't count. */
export const nameKey = (name: string) => tidyName(name).toLowerCase();

/** Friends (not the phone's owner) with this name, ignoring case and spacing. */
export function friendsNamed(db: NoDuesDB, name: string): Promise<PersonRecord[]> {
  const key = nameKey(name);
  return db.people.filter((p) => !p.isSelf && nameKey(p.name) === key).toArray();
}

/**
 * Adds someone to a bill and returns their id. A saved friend with the same
 * name (ignoring case and spaces) is reused, so their UPI ID and history carry over.
 */
export async function addPersonToBill(db: NoDuesDB, billId: Id, name: string): Promise<Id> {
  const clean = tidyName(name);
  if (clean === '') throw new Error('A name is needed.');
  return db.transaction('rw', [...editTables(db), db.settings], async () => {
    const matches = await friendsNamed(db, clean);
    // A friend on the list wins over a forgotten one of the same name.
    const saved = matches.find((p) => !p.forgotten) ?? matches[0];
    const onBill = await db.billPeople.where('billId').equals(billId).toArray();
    if (saved && onBill.some((bp) => bp.personId === saved.id)) return saved.id;

    const personId = saved?.id ?? newId();
    if (saved) {
      await db.people.update(saved.id, { lastUsedAt: nowIso(), forgotten: false });
    } else {
      await db.people.add({
        id: personId,
        ownerId: currentOwnerId(),
        name: clean,
        upiId: null,
        isSelf: false,
        lastUsedAt: nowIso(),
      });
    }
    const position = Math.max(-1, ...onBill.map((bp) => bp.position)) + 1;
    // Someone who had paid before being taken off has still paid.
    const paid = (await db.bills.get(billId))?.removedPayments?.[personId];
    await db.billPeople.add({ billId, personId, position, ...(paid ?? { paidAt: null }) });
    await touch(db, billId);
    return personId;
  });
}

/** Remembers what someone taken off a bill had paid, or that they hadn't. */
async function keepPayment(db: NoDuesDB, person: BillPersonRecord): Promise<void> {
  const { billId, personId, paidAt, paidPaise, earlierPayments } = person;
  const before = (await db.bills.get(billId))?.removedPayments ?? {};
  if (paidAt === null && !(personId in before)) return;
  const kept: Record<Id, PaidDetails> = Object.fromEntries(
    Object.entries(before).filter(([id]) => id !== personId),
  );
  if (paidAt !== null) {
    kept[personId] = {
      paidAt,
      paidPaise: paidPaise ?? null,
      ...(earlierPayments && { earlierPayments }),
    };
  }
  await db.bills.update(billId, { removedPayments: kept });
}

/** Someone taken off a bill, kept so they can be put back. */
export interface RemovedPerson {
  billPerson: BillPersonRecord;
  assignments: AssignmentRecord[];
}

/**
 * Takes someone off a bill, with their assignments, and returns what was removed so it can be
 * undone. The payer can't be removed.
 */
export async function removePersonFromBill(
  db: NoDuesDB,
  billId: Id,
  personId: Id,
): Promise<RemovedPerson | null> {
  return db.transaction('rw', [...editTables(db), db.settings], async () => {
    const bill = await db.bills.get(billId);
    if (bill?.payerPersonId === personId) throw new Error('The payer can’t be removed.');
    const billPerson = await db.billPeople.get([billId, personId]);
    if (!billPerson) return null;
    const theirs = db.assignments
      .where('billId')
      .equals(billId)
      .filter((a) => a.personId === personId);
    const assignments = await theirs.toArray();
    await theirs.delete();
    await db.billPeople.delete([billId, personId]);
    await keepPayment(db, billPerson);
    await touch(db, billId);
    return { billPerson, assignments };
  });
}

/** Puts back someone removed with `removePersonFromBill`, in their old place. */
export async function restorePerson(db: NoDuesDB, removed: RemovedPerson): Promise<void> {
  const { billId } = removed.billPerson;
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
    if (!(await db.bills.get(billId))) return;
    await db.billPeople.put(removed.billPerson);
    // Only lines still on the bill get their assignments back.
    const lineIds = new Set(await db.billLines.where('billId').equals(billId).primaryKeys());
    await db.assignments.bulkPut(removed.assignments.filter((a) => lineIds.has(a.lineId)));
    await touch(db, billId);
  });
}

/**
 * Puts back people taken off an item, to undo that. Anyone given the item since keeps it, and
 * anyone no longer on the bill stays off.
 */
export async function restoreLineAssignments(
  db: NoDuesDB,
  billId: Id,
  lineId: Id,
  removed: readonly AssignmentRecord[],
): Promise<void> {
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
    if (!(await db.billLines.get(lineId))) return;
    const people = await db.billPeople.where('billId').equals(billId).toArray();
    const onBill = new Set(people.map((bp) => bp.personId));
    const now = await db.assignments.where('lineId').equals(lineId).toArray();
    const hasIt = new Set(now.map((a) => a.personId));
    await db.assignments.bulkPut(
      removed.filter((a) => onBill.has(a.personId) && !hasIt.has(a.personId)),
    );
    await touch(db, billId);
  });
}

/**
 * Gives an item to these people, or takes it off them if they all have it. Goes by what is
 * stored, so quick taps each count. Returns the assignments taken off.
 */
export async function toggleAssignees(
  db: NoDuesDB,
  billId: Id,
  lineId: Id,
  personIds: readonly Id[],
): Promise<AssignmentRecord[]> {
  return db.transaction('rw', [...editTables(db), db.settings], async () => {
    const keys = personIds.map((personId): [Id, Id] => [lineId, personId]);
    const had = (await db.assignments.bulkGet(keys)).filter((a) => a !== undefined);
    if (had.length === personIds.length) {
      await db.assignments.bulkDelete(keys);
      await touch(db, billId);
      return had;
    }
    await db.assignments.bulkPut(
      personIds.map((personId) => ({ billId, lineId, personId, shares: 1 })),
    );
    await touch(db, billId);
    return [];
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
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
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
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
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
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
    await db.assignments.where('lineId').equals(lineId).delete();
    await db.assignments.bulkPut(
      personIds.map((personId) => ({ billId, lineId, personId, shares: 1 })),
    );
    await touch(db, billId);
  });
}

/** Marks a draft as shared, once everything on it has been given to someone. */
export async function finishDraft(db: NoDuesDB, billId: Id): Promise<void> {
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
    if ((await db.bills.get(billId))?.status !== 'draft') return;
    await db.bills.update(billId, { status: 'sent' });
    await touch(db, billId);
  });
}

export async function setBillStatus(db: NoDuesDB, billId: Id, status: BillStatus) {
  await db.bills.update(billId, { status, updatedAt: nowIso() });
}

/**
 * Marks whether someone has paid their share. Paying again after the bill went up adds to what
 * they paid before, and marking them as not paid takes back only the latest payment. Once
 * everyone with something to pay has, the bill is settled and moves to History, and unticking
 * anyone brings it back. Returns its status.
 */
export async function setPersonPaid(
  db: NoDuesDB,
  billId: Id,
  personId: Id,
  paid: boolean,
): Promise<BillStatus | undefined> {
  return db.transaction('rw', [...editTables(db), db.settings], async () => {
    const loaded = await loadBill(db, billId);
    if (!loaded) return undefined;
    const now = await db.billPeople.get([billId, personId]);
    if (!now) return loaded.bill.status;
    const earlier = now.earlierPayments ?? [];
    if (!paid) {
      const last = earlier.at(-1);
      await db.billPeople.update([billId, personId], {
        paidAt: last?.paidAt ?? null,
        paidPaise: last?.paidPaise ?? null,
        earlierPayments: earlier.slice(0, -1),
      });
    } else {
      const share = sharesOwed(loaded)?.get(personId) ?? null;
      const { paidAt, paidPaise = null } = now;
      // Someone who has already paid all of it has nothing more to record.
      if (paidAt === null || (share !== null && stillOwes(share, now) > 0)) {
        await db.billPeople.update([billId, personId], {
          paidAt: nowIso(),
          paidPaise: share,
          ...(paidAt !== null && { earlierPayments: [...earlier, { paidAt, paidPaise }] }),
        });
      }
    }
    if (loaded.bill.status === 'draft') await db.bills.update(billId, { status: 'sent' });
    await touch(db, billId);
    return (await db.bills.get(billId))?.status;
  });
}

/** Everything stored for one bill, kept so a deleted bill can be put back. */
export interface BillSnapshot {
  bill: BillRecord;
  lines: BillLineRecord[];
  people: BillPersonRecord[];
  assignments: AssignmentRecord[];
  photos: PhotoRecord[];
  unfinished: UnfinishedLine[];
}

const billTables = (db: NoDuesDB) => [
  db.bills,
  db.billLines,
  db.billPeople,
  db.assignments,
  db.photos,
  db.settings,
];

/** Deletes a bill and everything on it, and returns it all so the delete can be undone. */
export async function deleteBill(db: NoDuesDB, billId: Id): Promise<BillSnapshot | null> {
  return db.transaction('rw', billTables(db), async () => {
    const bill = await db.bills.get(billId);
    if (!bill) return null;
    const lines = db.billLines.where('billId').equals(billId);
    const people = db.billPeople.where('billId').equals(billId);
    const assignments = db.assignments.where('billId').equals(billId);
    const photos = db.photos.where('billId').equals(billId);
    const [lineRows, peopleRows, assignmentRows, photoRows] = await Promise.all([
      lines.toArray(),
      people.toArray(),
      assignments.toArray(),
      photos.toArray(),
    ]);
    const snapshot: BillSnapshot = {
      bill,
      lines: lineRows,
      people: peopleRows,
      assignments: assignmentRows,
      photos: photoRows,
      unfinished: await loadUnfinished(db, billId),
    };
    await saveUnfinished(db, billId, []);
    await Promise.all([lines.delete(), people.delete(), assignments.delete(), photos.delete()]);
    await db.bills.delete(billId);
    return snapshot;
  });
}

/** Puts back a bill deleted with `deleteBill`. */
export async function restoreBill(db: NoDuesDB, snapshot: BillSnapshot): Promise<void> {
  await db.transaction('rw', billTables(db), async () => {
    await db.bills.put(snapshot.bill);
    await db.billLines.bulkPut(snapshot.lines);
    await db.billPeople.bulkPut(snapshot.people);
    await db.assignments.bulkPut(snapshot.assignments);
    await db.photos.bulkPut(snapshot.photos);
    await saveUnfinished(db, snapshot.bill.id, snapshot.unfinished);
  });
}

/** A draft nobody typed into or scanned: no name, photo or lines, and nobody but the payer. */
const isEmptyDraft = (
  bill: BillRecord,
  counts: { lines: number; people: number; unfinished: number },
) =>
  bill.status === 'draft' &&
  bill.photoId === null &&
  bill.restaurant === null &&
  bill.printedTotalPaise === null &&
  counts.lines === 0 &&
  counts.unfinished === 0 &&
  counts.people <= 1;

/**
 * Deletes drafts that were started and left empty, except `keepId`. Called from
 * the Bills tab, which is never open while a draft is being edited.
 */
export async function purgeEmptyDrafts(db: NoDuesDB, keepId?: Id): Promise<number> {
  const drafts = await db.bills.where('status').equals('draft').toArray();
  let removed = 0;
  for (const bill of drafts) {
    if (bill.id === keepId) continue;
    const [lines, people, unfinished] = await Promise.all([
      db.billLines.where('billId').equals(bill.id).count(),
      db.billPeople.where('billId').equals(bill.id).count(),
      loadUnfinished(db, bill.id),
    ]);
    if (isEmptyDraft(bill, { lines, people, unfinished: unfinished.length })) {
      await deleteBill(db, bill.id);
      removed++;
    }
  }
  return removed;
}

/** Friends saved from earlier bills, most recently used first. */
export async function savedFriends(db: NoDuesDB): Promise<PersonRecord[]> {
  const people = await db.people.filter((p) => !p.isSelf && !p.forgotten).toArray();
  return people.sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''));
}

export interface BillSummary {
  bill: BillRecord;
  /** As the items screen shows it: a line being retyped counts as what's typed so far. */
  totalPaise: Paise;
  peopleCount: number;
  /** Everyone on the bill but the payer, in the order they were added. */
  friendNames: string[];
  /** Lines still being typed. */
  unfinishedCount: number;
}

/** Each bill's total, people and line count, in three queries however many bills there are. */
async function summarise(db: NoDuesDB, bills: BillRecord[]) {
  const ids = bills.map((b) => b.id);
  const [unfinished, lines, billPeople, people] = await Promise.all([
    db.settings.bulkGet(ids.map(unfinishedKey)),
    db.billLines.where('billId').anyOf(ids).toArray(),
    db.billPeople.where('billId').anyOf(ids).toArray(),
    db.people.toArray(),
  ]);
  const names = new Map(people.filter((p) => !p.isSelf).map((p) => [p.id, p.name]));
  return bills.map((bill, i) => {
    const own = lines.filter((l) => l.billId === bill.id);
    const typing = ((unfinished[i]?.value ?? []) as UnfinishedLine[]).map(({ line }) => line);
    const typingIds = new Set(typing.map((l) => l.id));
    const onBill = billPeople
      .filter((bp) => bp.billId === bill.id)
      .sort((a, b) => a.position - b.position);
    const summary: BillSummary = {
      bill,
      totalPaise:
        own.reduce((sum, l) => (typingIds.has(l.id) ? sum : sum + l.amountPaise), 0) +
        typing.reduce((sum, l) => sum + (lineAmount(l) ?? 0), 0),
      peopleCount: onBill.length,
      friendNames: onBill.flatMap((bp) => {
        const name = names.get(bp.personId);
        return name === undefined ? [] : [name];
      }),
      unfinishedCount: typing.length,
    };
    return { summary, lineCount: own.length };
  });
}

const summaryTables = (db: NoDuesDB) => [
  db.bills,
  db.billLines,
  db.billPeople,
  db.people,
  db.settings,
];

/** Bills not yet settled, most recently changed first. */
export async function listOpenBills(db: NoDuesDB): Promise<BillSummary[]> {
  return db.transaction('r', summaryTables(db), async () => {
    const bills = await db.bills.where('status').notEqual('settled').toArray();
    bills.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const summaries = await summarise(db, bills);
    // Drafts left empty aren't bills yet.
    return summaries
      .filter(
        ({ summary: { bill, peopleCount, unfinishedCount }, lineCount }) =>
          !isEmptyDraft(bill, {
            lines: lineCount,
            people: peopleCount,
            unfinished: unfinishedCount,
          }),
      )
      .map(({ summary }) => summary);
  });
}

/** Bills everyone has paid, newest meal first. */
export async function listSettledBills(db: NoDuesDB): Promise<BillSummary[]> {
  return db.transaction('r', summaryTables(db), async () => {
    const bills = await db.bills.where('status').equals('settled').toArray();
    bills.sort((a, b) => b.billedAt.localeCompare(a.billedAt));
    return (await summarise(db, bills)).map(({ summary }) => summary);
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
