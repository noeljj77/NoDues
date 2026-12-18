import type { IndexableType, Table } from 'dexie';
import { tidyName } from '../db/bills.ts';
import type { NoDuesDB, PersonRecord, PhotoRecord } from '../db/schema.ts';
import { outboxEntry, outboxId, type OutboxEntry, type SyncedTable } from './outbox.ts';
import { RemoteError, type SyncRemote } from './remote.ts';
import {
  fromRemote,
  localKey,
  photoPath,
  REMOTE_TABLE,
  remoteKey,
  SYNC_ORDER,
  toRemote,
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
    for (const entry of sent) {
      const current = await db.outbox.get(entry.id);
      if (current?.rev === entry.rev) await db.outbox.delete(entry.id);
    }
    for (const [entry, error] of refused) {
      const current = await db.outbox.get(entry.id);
      if (current?.rev === entry.rev) {
        await db.outbox.update(entry.id, { failures: (current.failures ?? 0) + 1, error });
      }
    }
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
    refusal(error);
    if (items.length === 1) {
      refused(items[0] as T, refusal(error));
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
    const rows = await rowsOf(db, table).bulkGet(queued.map((e) => e.key as IndexableType));
    const upserts: { entry: OutboxEntry; row: AnyRow }[] = [];
    const deletes: OutboxEntry[] = [];
    queued.forEach((entry, i) => {
      const row = rows[i];
      if (row) upserts.push({ entry, row });
      else deletes.push(entry);
    });

    const sent: OutboxEntry[] = [];
    const refused = new Map<OutboxEntry, string>();

    // Deleted photos are always removed from the account, backup or not.
    if (deletes.length > 0) {
      await sendEach(
        deletes,
        async (group) => {
          if (table === 'photos') {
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
    const toSend = table === 'photos' && !backupPhotos ? [] : upserts;
    if (toSend !== upserts) sent.push(...upserts.map((u) => u.entry));

    for (let i = 0; i < toSend.length; i += UPSERT_BATCH) {
      await sendEach(
        toSend.slice(i, i + UPSERT_BATCH),
        async (group) => {
          if (table === 'photos') {
            for (const { row } of group) {
              const photo = row as unknown as PhotoRecord;
              await remote.putPhoto(photoPath(remote.userId, photo.id), photo.bytes, photo.type);
            }
          }
          await remote.upsert(
            remoteTable,
            group.map(({ row }) => toRemote(table, row as never, remote.userId)),
          );
        },
        (u) => sent.push(u.entry),
        (u, error) => refused.set(u.entry, error),
      );
    }

    await settle(db, sent, refused);
    sentCount += sent.length;
    refusedTotal += refused.size;
  }
  return { sent: sentCount, refused: refusedTotal };
}

type Cursors = Partial<Record<SyncedTable, string>>;

/** Writes rows from the account, except any this phone has changed and not yet sent. */
async function applyRows(
  raw: NoDuesDB,
  remote: SyncRemote,
  table: SyncedTable,
  page: RemoteRow[],
): Promise<number> {
  // Photo bytes download before the write, which can't wait on the network.
  const bytes = new Map<string, ArrayBuffer>();
  if (table === 'photos') {
    const live = page.filter((r) => !r.deleted_at).map((r) => String(r.id));
    const have = await raw.photos.bulkGet(live);
    for (const [i, id] of live.entries()) {
      if (have[i]) continue;
      const got = await remote.getPhoto(photoPath(remote.userId, id));
      if (got) bytes.set(id, got);
    }
  }
  const rows = rowsOf(raw, table);
  return raw.transaction('rw', rows, raw.outbox, async () => {
    let applied = 0;
    for (const r of page) {
      const key = localKey(table, r);
      if (await raw.outbox.get(outboxId(table, key))) continue;
      if (r.deleted_at) {
        await rows.delete(key);
      } else if (table === 'photos') {
        const photo = fromRemote(table, r) as Omit<PhotoRecord, 'bytes'>;
        const existing = await raw.photos.get(photo.id);
        const photoBytes = existing?.bytes ?? bytes.get(photo.id);
        if (!photoBytes) continue;
        await raw.photos.put({ ...photo, bytes: photoBytes });
      } else {
        await rows.put(fromRemote(table, r) as unknown as AnyRow);
      }
      applied++;
    }
    return applied;
  });
}

/** Fetches everything changed in the account since the last pull. */
export async function pull(raw: NoDuesDB, remote: SyncRemote): Promise<number> {
  const cursors = ((await raw.settings.get(CURSORS_KEY))?.value ?? {}) as Cursors;
  let received = 0;
  for (const table of SYNC_ORDER) {
    const last = cursors[table];
    let since = last ? new Date(Date.parse(last) - PULL_OVERLAP_MS).toISOString() : null;
    let newest = last;
    for (;;) {
      const page = await remote.changedSince(REMOTE_TABLE[table], since, PULL_PAGE);
      received += await applyRows(raw, remote, table, page);
      const end = page.at(-1)?.changed_at;
      if (typeof end === 'string') {
        since = end;
        if (!newest || Date.parse(end) > Date.parse(newest)) newest = end;
      }
      if (page.length < PULL_PAGE) break;
    }
    if (newest && newest !== last) {
      cursors[table] = newest;
      await raw.settings.put({ key: CURSORS_KEY, value: cursors });
    }
  }
  return received;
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
    else if (!there.paidAt && bp.paidAt) await db.billPeople.update(there, { paidAt: bp.paidAt });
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
        const key = p.isSelf ? 'self' : `friend:${tidyName(p.name).toLowerCase()}`;
        groups.set(key, [...(groups.get(key) ?? []), p]);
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

/** Sends this phone's changes, fetches the account's, and tidies up duplicates. */
export async function syncOnce(
  { db, raw }: SyncDbs,
  remote: SyncRemote,
  options: SyncOptions,
): Promise<SyncReport> {
  const first = await push(db, remote, options);
  const received = await pull(raw, remote);
  let { sent, refused } = first;
  if ((await mergeDuplicatePeople(db)) > 0) {
    const again = await push(db, remote, options);
    sent += again.sent;
    refused = again.refused;
  }
  return { sent, refused, received };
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
