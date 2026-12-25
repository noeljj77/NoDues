import type { IndexableType, Table } from 'dexie';
import { editTables, nameKey, refreshStatus } from '../db/bills.ts';
import { chunks } from '../lib/chunks.ts';
import type { BillPersonRecord, NoDuesDB, PersonRecord, PhotoRecord } from '../db/schema.ts';
import {
  outboxEntry,
  outboxId,
  type OutboxEntry,
  type RowKey,
  type SyncedTable,
} from './outbox.ts';
import { RemoteError, type SyncRemote } from './remote.ts';
import {
  fromRemote,
  localKey,
  photoPath,
  REMOTE_TABLE,
  remoteKey,
  SYNC_ORDER,
  toRemote,
  type RemotePhoto,
  type RemoteRow,
} from './rows.ts';

/**
 * Sync works on two connections to the same database: `db`, the app's, which queues every change
 * in the outbox, and `raw`, which writes rows arriving from the account without queueing them
 * to be sent straight back.
 */
export interface SyncDbs {
  db: NoDuesDB;
  raw: NoDuesDB;
}

export interface SyncOptions {
  /** Send bill photos to the account. Off unless the user turns on photo backup. */
  backupPhotos: boolean;
}

export interface SyncReport {
  /** Rows sent to the account. */
  sent: number;
  /** Rows the account refused; they stay queued and are tried again next time. */
  refused: number;
  /** Rows that arrived from the account. */
  received: number;
}

const CURSORS_KEY = 'sync.cursors';
const UPSERT_BATCH = 200;
const PULL_PAGE = 500;
// Photos are held in memory while they move, so only a few go at a time.
const PHOTO_BATCH = 4;
/**
 * Each pull goes back this far before the newest change it last saw, in case a write that
 * started earlier finished later. Rows fetched twice are written twice, which changes nothing.
 */
const PULL_OVERLAP_MS = 2 * 60_000;

type AnyRow = { [column: string]: unknown };
const rowsOf = (db: NoDuesDB, table: SyncedTable) => db.table<AnyRow>(table);

/** Rows changed on this phone and not yet in the account. */
export function pendingCount(db: NoDuesDB): Promise<number> {
  return db.outbox.count();
}

/** Rows the account has refused at least once. */
export function refusedCount(db: NoDuesDB): Promise<number> {
  return db.outbox.filter((e) => (e.failures ?? 0) > 0).count();
}

/** Queues every row of these tables to be sent, as on first sign-in. */
export async function enqueueAll(db: NoDuesDB, tables: readonly SyncedTable[] = SYNC_ORDER) {
  await db.transaction('rw', [db.outbox, ...tables.map((t) => db.table(t))], async () => {
    for (const table of tables) {
      const keys = (await rowsOf(db, table).toCollection().primaryKeys()) as (string | string[])[];
      await db.outbox.bulkPut(keys.map((key) => outboxEntry(table, key)));
    }
  });
}

/**
 * Gives everything made on this phone with no account to the account that just signed in, and
 * queues it all to be sent.
 */
export async function adoptLocalRows(db: NoDuesDB, userId: string): Promise<void> {
  await db.transaction('rw', [db.outbox, ...SYNC_ORDER.map((t) => db.table(t))], async () => {
    await db.bills.filter((b) => b.ownerId !== userId).modify({ ownerId: userId });
    await db.people.filter((p) => p.ownerId !== userId).modify({ ownerId: userId });
    await enqueueAll(db);
  });
}

/** Removes entries that were sent, unless the row changed again while it was being sent. */
async function settle(db: NoDuesDB, sent: OutboxEntry[], refused: Map<OutboxEntry, string>) {
  if (sent.length === 0 && refused.size === 0) return;
  await db.transaction('rw', db.outbox, async () => {
    const now = await db.outbox.bulkGet(sent.map((e) => e.id));
    await db.outbox.bulkDelete(sent.filter((e, i) => now[i]?.rev === e.rev).map((e) => e.id));
    const tried = [...refused];
    const current = await db.outbox.bulkGet(tried.map(([e]) => e.id));
    const unchanged = tried.flatMap(([entry, error], i) => {
      const c = current[i];
      return c?.rev === entry.rev ? [{ ...c, failures: (c.failures ?? 0) + 1, error }] : [];
    });
    await db.outbox.bulkPut(unchanged);
  });
}

const refusal = (error: unknown) => {
  if (error instanceof RemoteError && error.kind === 'rejected') return error.message;
  throw error;
};

/**
 * Sends a group of rows. If the account refuses the group, each row is sent alone, so one bad
 * row doesn't hold up the rest.
 */
async function sendEach<T>(
  items: T[],
  send: (group: T[]) => Promise<void>,
  done: (item: T) => void,
  refused: (item: T, error: string) => void,
) {
  try {
    await send(items);
    items.forEach(done);
  } catch (error) {
    const reason = refusal(error);
    if (items.length === 1) {
      refused(items[0] as T, reason);
      return;
    }
    for (const item of items) {
      try {
        await send([item]);
        done(item);
      } catch (e) {
        refused(item, refusal(e));
      }
    }
  }
}

/** Sends every queued change to the account, table by table. */
export async function push(
  db: NoDuesDB,
  remote: SyncRemote,
  { backupPhotos }: SyncOptions,
): Promise<{ sent: number; refused: number }> {
  const entries = await db.outbox.toArray();
  let sentCount = 0;
  let refusedTotal = 0;
  for (const table of SYNC_ORDER) {
    const queued = entries.filter((e) => e.table === table);
    if (queued.length === 0) continue;
    const remoteTable = REMOTE_TABLE[table];
    const isPhotos = table === 'photos';
    const keys = queued.map((e) => e.key as IndexableType);
    // A photo row holds the image itself, so only its key is read until its batch is sent.
    const photoIds = isPhotos
      ? new Set(await db.photos.where(':id').anyOf(keys).primaryKeys())
      : null;
    const rows = photoIds ? [] : await rowsOf(db, table).bulkGet(keys);
    const upserts: OutboxEntry[] = [];
    const deletes: OutboxEntry[] = [];
    queued.forEach((entry, i) => {
      if (photoIds ? photoIds.has(String(entry.key)) : rows[i]) upserts.push(entry);
      else deletes.push(entry);
    });
    const rowOf = new Map(queued.map((e, i) => [e.id, rows[i]]));

    const sent: OutboxEntry[] = [];
    const refused = new Map<OutboxEntry, string>();

    // Deleted photos are always removed from the account, backup or not.
    if (deletes.length > 0) {
      await sendEach(
        deletes,
        async (group) => {
          if (isPhotos) {
            await remote.removePhotos(group.map((e) => photoPath(remote.userId, String(e.key))));
          }
          await remote.markDeleted(
            remoteTable,
            group.map((e) => remoteKey(table, e.key)),
          );
        },
        (e) => sent.push(e),
        (e, error) => refused.set(e, error),
      );
    }

    // Without photo backup, photos stay on the phone; turning it on queues them all again.
    if (isPhotos && !backupPhotos) {
      sent.push(...upserts);
    } else {
      for (const batch of chunks(upserts, isPhotos ? PHOTO_BATCH : UPSERT_BATCH)) {
        if (isPhotos) {
          const photos = await db.photos.bulkGet(batch.map((e) => String(e.key)));
          batch.forEach((e, i) => rowOf.set(e.id, photos[i] as AnyRow | undefined));
        }
        // A row deleted since the batch was chosen has a newer entry that sends the delete.
        const ready = batch.filter((e) => rowOf.get(e.id));
        sent.push(...batch.filter((e) => !rowOf.get(e.id)));
        if (ready.length === 0) continue;
        await sendEach(
          ready,
          async (group) => {
            const groupRows = group.map((e) => rowOf.get(e.id) as AnyRow);
            if (isPhotos) {
              await Promise.all(
                (groupRows as unknown as PhotoRecord[]).map((photo) =>
                  remote.putPhoto(photoPath(remote.userId, photo.id), photo.bytes, photo.type),
                ),
              );
            }
            await remote.upsert(
              remoteTable,
              groupRows.map((row) => toRemote(table, row as never, remote.userId)),
            );
          },
          (e) => sent.push(e),
          (e, error) => refused.set(e, error),
        );
      }
    }

    await settle(db, sent, refused);
    sentCount += sent.length;
    refusedTotal += refused.size;
  }
  return { sent: sentCount, refused: refusedTotal };
}

type Cursors = Partial<Record<SyncedTable, string>>;

/** Every row belonging to a bill, as outbox keys. */
async function rowsOfBill(raw: NoDuesDB, billId: string): Promise<[SyncedTable, RowKey][]> {
  const own = <T extends object>(table: Table<T>) => table.where('billId').equals(billId);
  const [lines, people, assignments, photos] = await Promise.all([
    own(raw.billLines).primaryKeys(),
    own(raw.billPeople).primaryKeys(),
    own(raw.assignments).primaryKeys(),
    own(raw.photos).primaryKeys(),
  ]);
  return [
    ['bills', billId],
    ...lines.map((k): [SyncedTable, RowKey] => ['billLines', k as RowKey]),
    ...people.map((k): [SyncedTable, RowKey] => ['billPeople', k as RowKey]),
    ...assignments.map((k): [SyncedTable, RowKey] => ['assignments', k as RowKey]),
    ...photos.map((k): [SyncedTable, RowKey] => ['photos', k as RowKey]),
  ];
}

/**
 * Bills deleted on another phone. One changed here since is kept, and all of it is queued so the
 * account gets it back whole. Any other goes with everything on it, including rows the other
 * phone never knew about.
 */
async function applyDeletedBills(raw: NoDuesDB, page: RemoteRow[]): Promise<void> {
  for (const id of page.filter((r) => r.deleted_at).map((r) => String(r.id))) {
    await raw.transaction('rw', [...SYNC_ORDER.map((t) => raw.table(t)), raw.outbox], async () => {
      if (!(await raw.bills.get(id))) return;
      const rows = await rowsOfBill(raw, id);
      if (await raw.outbox.get(outboxId('bills', id))) {
        await raw.outbox.bulkPut(rows.map(([table, key]) => outboxEntry(table, key)));
        return;
      }
      for (const [table, key] of rows) {
        await rowsOf(raw, table).delete(key);
        await raw.outbox.delete(outboxId(table, key));
      }
    });
  }
}

/** What this phone keeps about a row and the account doesn't, so fetching the row can't lose it. */
async function onlyHere(raw: NoDuesDB, table: SyncedTable, key: RowKey, incoming: AnyRow) {
  if (table === 'bills') {
    const removedPayments = (await raw.bills.get(key as string))?.removedPayments;
    return removedPayments ? { removedPayments } : {};
  }
  if (table !== 'billPeople') return {};
  const here = await raw.billPeople.get(key as [string, string]);
  // Earlier payments only belong to the top-up that followed them.
  const { paidAt } = incoming as unknown as BillPersonRecord;
  if (!here?.earlierPayments || here.paidAt !== paidAt) return {};
  return { earlierPayments: here.earlierPayments };
}

/** Writes rows from the account, except any this phone has changed and not yet sent. */
async function applyRows(
  raw: NoDuesDB,
  remote: SyncRemote,
  table: SyncedTable,
  page: RemoteRow[],
): Promise<number> {
  // Photo bytes download before the write, which can't wait on the network.
  // Bytes of photos this phone doesn't have yet. Photos it has keep the bytes they have.
  const bytes = new Map<string, ArrayBuffer>();
  if (table === 'photos') {
    const live = page.filter((r) => !r.deleted_at).map((r) => String(r.id));
    const have = new Set(await raw.photos.where(':id').anyOf(live).primaryKeys());
    await Promise.all(
      live.map(async (id) => {
        if (have.has(id)) return;
        const got = await remote.getPhoto(photoPath(remote.userId, id));
        if (got) bytes.set(id, got);
      }),
    );
  }
  if (table === 'bills') await applyDeletedBills(raw, page);
  const rows = rowsOf(raw, table);
  return raw.transaction('rw', rows, raw.outbox, async () => {
    const keys = page.map((r) => localKey(table, r));
    const unsent = await raw.outbox.bulkGet(keys.map((k) => outboxId(table, k)));
    const deletes: RowKey[] = [];
    const puts: AnyRow[] = [];
    let updated = 0;
    for (const [i, r] of page.entries()) {
      if (unsent[i]) continue;
      if (r.deleted_at) {
        deletes.push(keys[i] as RowKey);
      } else if (table === 'photos') {
        const photo = fromRemote(table, r) as RemotePhoto;
        const fetched = bytes.get(photo.id);
        // A photo already on the phone keeps its bytes; only its details change.
        if (fetched) puts.push({ ...photo, bytes: fetched });
        else updated += await raw.photos.update(photo.id, photo);
      } else {
        const row = fromRemote(table, r) as unknown as AnyRow;
        puts.push({ ...(await onlyHere(raw, table, keys[i] as RowKey, row)), ...row });
      }
    }
    await rows.bulkDelete(deletes);
    await rows.bulkPut(puts);
    return deletes.length + puts.length + updated;
  });
}

export interface Pulled {
  /** Rows received, per table. */
  counts: Partial<Record<SyncedTable, number>>;
  /** Bills that had anything change. */
  billIds: Set<string>;
}

/** Fetches everything changed in the account since the last pull. */
export async function pull(raw: NoDuesDB, remote: SyncRemote): Promise<Pulled> {
  const cursors = ((await raw.settings.get(CURSORS_KEY))?.value ?? {}) as Cursors;
  const counts: Pulled['counts'] = {};
  const billIds = new Set<string>();
  for (const table of SYNC_ORDER) {
    const last = cursors[table];
    const size = table === 'photos' ? PHOTO_BATCH : PULL_PAGE;
    let since = last ? new Date(Date.parse(last) - PULL_OVERLAP_MS).toISOString() : null;
    let newest = last;
    for (;;) {
      const page = await remote.changedSince(REMOTE_TABLE[table], since, size);
      counts[table] = (counts[table] ?? 0) + (await applyRows(raw, remote, table, page));
      for (const r of page) {
        const billId = table === 'bills' ? r.id : r.bill_id;
        if (typeof billId === 'string') billIds.add(billId);
      }
      const end = page.at(-1)?.changed_at;
      if (typeof end === 'string') {
        since = end;
        if (!newest || Date.parse(end) > Date.parse(newest)) {
          newest = end;
          // Saved page by page, so a pull cut short carries on from here.
          cursors[table] = newest;
          await raw.settings.put({ key: CURSORS_KEY, value: cursors });
        }
      }
      if (page.length < size) break;
    }
  }
  return { counts, billIds };
}

/** Moves everything of `from`'s onto `into`, then deletes `from`. */
async function mergePerson(db: NoDuesDB, from: PersonRecord, into: PersonRecord) {
  const both = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));
  await db.people.put({
    ...into,
    name: into.name || from.name,
    upiId: into.upiId ?? from.upiId,
    lastUsedAt: both(into.lastUsedAt, from.lastUsedAt),
    ...(into.forgotten && from.forgotten ? { forgotten: true } : { forgotten: false }),
  });
  await db.bills.filter((b) => b.payerPersonId === from.id).modify({ payerPersonId: into.id });
  for (const bp of await db.billPeople.where('personId').equals(from.id).toArray()) {
    await db.billPeople.delete([bp.billId, from.id]);
    const there = await db.billPeople.get([bp.billId, into.id]);
    if (!there) await db.billPeople.add({ ...bp, personId: into.id });
    else if (!there.paidAt && bp.paidAt) {
      await db.billPeople.update(there, { paidAt: bp.paidAt, paidPaise: bp.paidPaise ?? null });
    }
  }
  for (const a of await db.assignments.where('personId').equals(from.id).toArray()) {
    await db.assignments.delete([a.lineId, from.id]);
    if (!(await db.assignments.get([a.lineId, into.id]))) {
      await db.assignments.add({ ...a, personId: into.id });
    }
  }
  await db.people.delete(from.id);
}

/**
 * Two phones that each made a "you", or each saved a friend with the same name, end up with two
 * records for one person. Merges each such pair into the one with the smaller id, so every
 * phone picks the same one. Returns how many records were merged away.
 */
export async function mergeDuplicatePeople(db: NoDuesDB): Promise<number> {
  return db.transaction(
    'rw',
    [db.people, db.bills, db.billPeople, db.assignments, db.outbox],
    async () => {
      const groups = new Map<string, PersonRecord[]>();
      for (const p of await db.people.toArray()) {
        const key = p.isSelf ? 'self' : `friend:${nameKey(p.name)}`;
        const group = groups.get(key);
        if (group) group.push(p);
        else groups.set(key, [p]);
      }
      let merged = 0;
      for (const group of groups.values()) {
        if (group.length < 2) continue;
        group.sort((a, b) => (a.id < b.id ? -1 : 1));
        const [head, ...rest] = group as [PersonRecord, ...PersonRecord[]];
        let into = head;
        for (const from of rest) {
          await mergePerson(db, from, into);
          into = (await db.people.get(into.id)) ?? into;
          merged++;
        }
      }
      return merged;
    },
  );
}

/**
 * Changes made to one bill on two phones can each be fine and still not fit together. Puts back
 * anyone who was taken off the bill on one phone and given an item on the other, and works out
 * again whether everyone has paid.
 */
async function repairBills(db: NoDuesDB, billIds: Iterable<string>): Promise<void> {
  for (const billId of billIds) {
    await db.transaction('rw', [...editTables(db), db.settings, db.outbox], async () => {
      if (!(await db.bills.get(billId))) return;
      const people = await db.billPeople.where('billId').equals(billId).toArray();
      const on = new Set(people.map((bp) => bp.personId));
      let position = Math.max(-1, ...people.map((bp) => bp.position)) + 1;
      for (const { personId } of await db.assignments.where('billId').equals(billId).toArray()) {
        if (on.has(personId)) continue;
        on.add(personId);
        await db.billPeople.add({ billId, personId, position: position++, paidAt: null });
      }
      await refreshStatus(db, billId);
    });
  }
}

/**
 * Fetches the account's changes, settles any that clash with this phone's, then sends this
 * phone's. Fetching first is what shows that a bill changed here was deleted elsewhere.
 */
export async function syncOnce(
  { db, raw }: SyncDbs,
  remote: SyncRemote,
  options: SyncOptions,
): Promise<SyncReport> {
  const { counts, billIds } = await pull(raw, remote);
  // Duplicates only appear when people arrive from another phone.
  if (counts.people) await mergeDuplicatePeople(db);
  await repairBills(db, billIds);
  const { sent, refused } = await push(db, remote, options);
  return { sent, refused, received: Object.values(counts).reduce((a, b) => a + b, 0) };
}

/** Empties the phone, as after signing out. */
export async function clearLocalData(raw: NoDuesDB): Promise<void> {
  const tables: Table[] = [...SYNC_ORDER.map((t) => raw.table(t)), raw.outbox, raw.settings];
  await raw.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
  });
}

/** Turning photo backup on queues every photo; turning it off removes them from the account. */
export async function setPhotoBackup(db: NoDuesDB, remote: SyncRemote | null, on: boolean) {
  if (on) {
    await enqueueAll(db, ['photos']);
    return;
  }
  if (remote) await remote.removeAllPhotos();
  await db.outbox.where('table').equals('photos').delete();
}
