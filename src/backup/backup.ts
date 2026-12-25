import { loadUnfinished, nameKey, saveUnfinished } from '../db/bills.ts';
import {
  currentOwnerId,
  type NoDuesDB,
  type PersonRecord,
  type PhotoRecord,
} from '../db/schema.ts';
import type { Id } from '../domain/types.ts';
import {
  BACKUP_VERSION,
  BackupError,
  DATA_FILE,
  parseBackup,
  type BackupBill,
  type BackupData,
  type BackupPerson,
} from './format.ts';
import { ZipError, ZipReader, ZipWriter } from './zip.ts';

const LAST_BACKUP_KEY = 'backup.lastAt';
const SNOOZED_KEY = 'backup.snoozedAt';
/** How long bills can go without a backup before the Bills tab mentions it. */
export const REMIND_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

const getDate = async (db: NoDuesDB, key: string) =>
  ((await db.settings.get(key))?.value ?? null) as string | null;

export interface Backup {
  file: File;
  /** When the bills were read; changes after this aren't in the file. */
  createdAt: string;
  billCount: number;
}

/** A copy of a row without one of its fields. */
function omit<T extends object, K extends keyof T>(row: T, key: K): Omit<T, K> {
  const copy: Partial<T> = { ...row };
  Reflect.deleteProperty(copy, key);
  return copy as Omit<T, K>;
}

const pad = (n: number) => String(n).padStart(2, '0');

function fileName(date: Date): string {
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  return `NoDues-backup-${day}.zip`;
}

/** Everything on this phone in one .zip: bills, friends, payment details and photos. */
export async function createBackup(db: NoDuesDB, now = new Date()): Promise<Backup> {
  const data: BackupData = await db.transaction(
    'r',
    [db.people, db.bills, db.billLines, db.billPeople, db.assignments, db.settings],
    async () => {
      const people = await db.people.toArray();
      const known = new Set(people.map((p) => p.id));
      const bills: BackupBill[] = [];
      for (const bill of await db.bills.toArray()) {
        const [lines, onBill, assignments, unfinished] = await Promise.all([
          db.billLines.where('billId').equals(bill.id).toArray(),
          db.billPeople.where('billId').equals(bill.id).toArray(),
          db.assignments.where('billId').equals(bill.id).toArray(),
          loadUnfinished(db, bill.id),
        ]);
        // Leftovers pointing at a line or person that's gone would make the file unreadable.
        const lineIds = new Set(lines.map((l) => l.id));
        const present = onBill.filter((p) => known.has(p.personId));
        const presentIds = new Set(present.map((p) => p.personId));
        bills.push({
          bill: omit(bill, 'ownerId'),
          lines: lines.map((l) => omit(l, 'billId')),
          people: present.map((p) => omit(p, 'billId')),
          assignments: assignments
            .filter((a) => lineIds.has(a.lineId) && presentIds.has(a.personId))
            .map((a) => omit(a, 'billId')),
          unfinished,
          photo: null,
        });
      }
      return {
        app: 'NoDues',
        version: BACKUP_VERSION,
        createdAt: now.toISOString(),
        people: people.map((p) => omit(p, 'ownerId')),
        bills,
      };
    },
  );

  const zip = new ZipWriter();
  // One photo at a time: together they can be more than a phone will hold in memory.
  for (const entry of data.bills) {
    if (entry.bill.photoId === null) continue;
    const photo = await db.photos.get(entry.bill.photoId);
    if (!photo) continue;
    const file = `photos/${photo.id}.${photo.type === 'image/png' ? 'png' : 'jpg'}`;
    zip.add(file, new Uint8Array(photo.bytes));
    entry.photo = { ...omit(omit(photo, 'bytes'), 'billId'), file };
  }
  const text = JSON.stringify(data);
  // Better to find out now than when the backup is needed.
  parseBackup(text);
  zip.add(DATA_FILE, new TextEncoder().encode(text));
  return {
    file: new File([zip.finish()], fileName(now), { type: 'application/zip' }),
    createdAt: data.createdAt,
    billCount: data.bills.length,
  };
}

/** Remembers that everything up to `createdAt` is safely in a file. */
export async function markBackedUp(db: NoDuesDB, createdAt: string): Promise<void> {
  await db.settings.put({ key: LAST_BACKUP_KEY, value: createdAt });
}

export const lastBackupAt = (db: NoDuesDB) => getDate(db, LAST_BACKUP_KEY);

/** Bills changed since the last backup, once it has been long enough to mention; otherwise 0. */
export async function billsToRemindAbout(db: NoDuesDB, now = Date.now()): Promise<number> {
  const [last, snoozed] = await Promise.all([lastBackupAt(db), getDate(db, SNOOZED_KEY)]);
  const unsaved = (await db.bills.toArray()).filter((b) => last === null || b.updatedAt > last);
  if (unsaved.length === 0) return 0;
  const oldest = Math.min(...unsaved.map((b) => Date.parse(b.updatedAt)));
  const since = Math.max(oldest, snoozed === null ? 0 : Date.parse(snoozed));
  return now - since >= REMIND_AFTER_MS ? unsaved.length : 0;
}

export async function snoozeReminder(db: NoDuesDB, now = new Date()): Promise<void> {
  await db.settings.put({ key: SNOOZED_KEY, value: now.toISOString() });
}

/** A backup file that has been checked and is ready to add. */
export interface OpenedBackup {
  data: BackupData;
  zip: ZipReader;
  /** Bills in the file that aren't on this phone. */
  newBills: number;
}

export async function openBackup(db: NoDuesDB, file: Blob): Promise<OpenedBackup> {
  let zip: ZipReader;
  try {
    zip = await ZipReader.open(file);
  } catch (error) {
    if (error instanceof ZipError) throw new BackupError('This isn’t a NoDues backup.');
    throw error;
  }
  // Unpacked and compressed again, everything can end up inside a folder.
  const name = zip.names.find((n) => n === DATA_FILE || /^[^/]+\/nodues\.json$/.test(n));
  if (name === undefined) throw new BackupError('This isn’t a NoDues backup.');
  const bytes = await zip.read(name);
  if (!bytes) {
    throw new BackupError(
      'This backup is damaged and can’t be read. Nothing on this phone was changed.',
    );
  }
  const data = parseBackup(new TextDecoder().decode(bytes));
  const folder = name.slice(0, -DATA_FILE.length);
  for (const { photo } of data.bills) if (photo) photo.file = folder + photo.file;
  const here = await db.bills.bulkGet(data.bills.map((b) => b.bill.id));
  return { data, zip, newBills: here.filter((b) => b === undefined).length };
}

const sameUpi = (a: string | null, b: string | null) => a?.toLowerCase() === b?.toLowerCase();
const upiFits = (a: string | null, b: string | null) => a === null || b === null || sameUpi(a, b);

/** Whether the backup's owner is this phone's owner, rather than someone else's backup. */
const isSameOwner = (here: PersonRecord, saved: BackupPerson) =>
  (here.name === '' && here.upiId === null) ||
  (here.upiId !== null && sameUpi(here.upiId, saved.upiId)) ||
  (nameKey(here.name) === nameKey(saved.name) && upiFits(here.upiId, saved.upiId));

/**
 * Adds the backup's people and returns who each became here. People already on this phone keep
 * their details; only blanks are filled in. A friend with the same name but another UPI ID is
 * kept apart, off the Friends list, so old bills never pay the wrong person.
 */
async function restorePeople(db: NoDuesDB, saved: readonly BackupPerson[]): Promise<Map<Id, Id>> {
  return db.transaction('rw', db.people, async () => {
    const here = await db.people.toArray();
    const ids = new Set(here.map((p) => p.id));
    const became = new Map<Id, Id>();
    const taken = new Set<Id>();
    for (const { id } of saved) {
      if (!ids.has(id)) continue;
      became.set(id, id);
      taken.add(id);
    }
    for (const person of saved) {
      if (became.has(person.id)) continue;
      const self = here.find((p) => p.isSelf);
      const match =
        person.isSelf && self && !taken.has(self.id) && isSameOwner(self, person)
          ? self
          : here.find(
              (p) =>
                !p.isSelf &&
                !taken.has(p.id) &&
                (p.forgotten ?? false) === (person.forgotten ?? false) &&
                nameKey(p.name) === nameKey(person.name) &&
                upiFits(p.upiId, person.upiId),
            );
      if (match) {
        became.set(person.id, match.id);
        taken.add(match.id);
        const name = match.name === '' ? person.name : match.name;
        await db.people.update(match.id, { name, upiId: match.upiId ?? person.upiId });
        continue;
      }
      const isSelf = person.isSelf && !self;
      const clash = here.some(
        (p) => !p.isSelf && !p.forgotten && nameKey(p.name) === nameKey(person.name),
      );
      const added: PersonRecord = {
        ...person,
        ownerId: currentOwnerId(),
        isSelf,
        forgotten: (person.forgotten ?? false) || (!isSelf && clash),
      };
      await db.people.add(added);
      here.push(added);
      taken.add(added.id);
      became.set(person.id, added.id);
    }
    return became;
  });
}

export interface RestoreResult {
  added: number;
  alreadyHere: number;
  /** Bills added without their photo, because it was damaged or missing in the file. */
  photosMissing: number;
}

/**
 * Adds the bills that aren't on this phone. Bills already here are never touched. Each bill is
 * added whole or not at all, so running it again after an interruption finishes the job.
 */
export async function restoreBackup(
  db: NoDuesDB,
  { data, zip }: OpenedBackup,
  onProgress?: (done: number, total: number) => void,
): Promise<RestoreResult> {
  const wasEmpty = (await db.bills.count()) === 0;
  const became = await restorePeople(db, data.people);
  const personHere = (id: Id) => {
    const here = became.get(id);
    if (here === undefined) throw new Error('A person is missing from the backup.');
    return here;
  };
  const result: RestoreResult = { added: 0, alreadyHere: 0, photosMissing: 0 };
  for (const [i, entry] of data.bills.entries()) {
    onProgress?.(i, data.bills.length);
    const billId = entry.bill.id;
    if (await db.bills.get(billId)) {
      result.alreadyHere++;
      continue;
    }
    // Read before the transaction: IndexedDB closes one that waits for anything else.
    const bytes = entry.photo ? await zip.read(entry.photo.file) : null;
    let photo: PhotoRecord | null = null;
    if (entry.photo && bytes) {
      photo = { ...omit(entry.photo, 'file'), billId, bytes };
    }
    await db.transaction(
      'rw',
      [db.bills, db.billLines, db.billPeople, db.assignments, db.photos, db.settings],
      async () => {
        await db.bills.add({
          ...entry.bill,
          ownerId: currentOwnerId(),
          payerPersonId: personHere(entry.bill.payerPersonId),
          photoId: photo?.id ?? null,
          ...(entry.bill.removedPayments && {
            removedPayments: Object.fromEntries(
              Object.entries(entry.bill.removedPayments).map(([id, paid]) => [
                became.get(id) ?? id,
                paid,
              ]),
            ),
          }),
        });
        await db.billLines.bulkAdd(entry.lines.map((l) => ({ ...l, billId })));
        await db.billPeople.bulkAdd(
          entry.people.map((p) => ({ ...p, billId, personId: personHere(p.personId) })),
        );
        await db.assignments.bulkAdd(
          entry.assignments.map((a) => ({ ...a, billId, personId: personHere(a.personId) })),
        );
        if (photo) await db.photos.add(photo);
        await saveUnfinished(db, billId, entry.unfinished);
      },
    );
    result.added++;
    if (entry.bill.photoId !== null && !photo) result.photosMissing++;
  }
  // On a new phone the file just used is itself an up-to-date backup.
  if (wasEmpty) await markBackedUp(db, data.createdAt);
  return result;
}
