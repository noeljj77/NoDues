import 'fake-indexeddb/auto';
import { liveQuery } from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addPersonToBill,
  createDraftBill,
  deleteBill,
  getSelf,
  loadBill,
  removePersonFromBill,
  restoreBill,
  saveBillDetails,
  saveLines,
  setLineAssignees,
  setPersonPaid,
  type DraftLine,
} from '../db/bills.ts';
import { forgetFriend } from '../db/friends.ts';
import { LOCAL_OWNER_ID, NoDuesDB, setCurrentOwnerId } from '../db/schema.ts';
import { newId } from '../lib/ids.ts';
import {
  adoptLocalRows,
  clearLocalData,
  mergeDuplicatePeople,
  pendingCount,
  refusedCount,
  setPhotoBackup,
  syncOnce,
  type SyncDbs,
} from './engine.ts';
import { MemoryServer } from './memoryRemote.ts';
import { outboxId } from './outbox.ts';
import { RemoteError } from './remote.ts';
import { photoPath } from './rows.ts';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000001';

const opened: NoDuesDB[] = [];

/** A phone: the app's connection and the one sync writes arriving rows through. */
async function phone(): Promise<SyncDbs> {
  const name = `sync-${newId()}`;
  const db = new NoDuesDB(name);
  const raw = new NoDuesDB(name, { recordChanges: false });
  await db.open();
  await raw.open();
  opened.push(db, raw);
  return { db, raw };
}

const line = (name: string, amountPaise: number, kind: DraftLine['kind'] = 'item'): DraftLine => ({
  id: newId(),
  kind,
  name,
  qty: 1,
  unitPaise: kind === 'item' ? amountPaise : null,
  amountPaise,
  confidence: 1,
  bbox: null,
  source: 'manual',
});

/** A bill paid by the phone's owner, shared with Asha, its one item split between both. */
async function makeBill({ db }: SyncDbs, restaurant = 'Dosa Corner') {
  const billId = await createDraftBill(db);
  await saveBillDetails(db, billId, { restaurant, billedAt: '2026-12-18T13:00:00.000Z' });
  const dosa = line('Masala Dosa', 24050);
  await saveLines(db, billId, [dosa, line('CGST', 601, 'tax')]);
  const asha = await addPersonToBill(db, billId, 'Asha');
  const self = await getSelf(db);
  await setLineAssignees(db, billId, dosa.id, [self.id, asha]);
  return { billId, asha, selfId: self.id };
}

let server: MemoryServer;
beforeEach(() => {
  server = new MemoryServer();
  setCurrentOwnerId(null);
});
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  setCurrentOwnerId(null);
});

const sync = (p: SyncDbs, user = USER, backupPhotos = false) =>
  syncOnce(p, server.remoteFor(user), { backupPhotos });

/** Signs a phone in: its local rows join the account, then it syncs. */
async function signIn(p: SyncDbs, user = USER, backupPhotos = false) {
  await adoptLocalRows(p.db, user);
  return sync(p, user, backupPhotos);
}

describe('outbox', () => {
  it('queues every row a change touches, once each', async () => {
    const p = await phone();
    const { billId } = await makeBill(p);
    const tables = (await p.db.outbox.toArray()).map((e) => e.table).sort();
    expect(tables).toEqual([
      'assignments',
      'assignments',
      'billLines',
      'billLines',
      'billPeople',
      'billPeople',
      'bills',
      'people',
      'people',
    ]);
    const before = await p.db.outbox.get(outboxId('bills', billId));
    await saveBillDetails(p.db, billId, { restaurant: 'Idli House', billedAt: '2026-12-18' });
    const after = await p.db.outbox.get(outboxId('bills', billId));
    expect(after?.rev).not.toBe(before?.rev);
    expect(await pendingCount(p.db)).toBe(9);
  });

  it('queues the rows a delete removes, including deletes by query', async () => {
    const p = await phone();
    const { billId } = await makeBill(p);
    await p.db.outbox.clear();
    await deleteBill(p.db, billId);
    expect(await pendingCount(p.db)).toBe(7);
    await p.db.billLines.where('billId').equals('nothing').delete();
    expect(await pendingCount(p.db)).toBe(7);
  });

  it('leaves settings, and writes from the account, out', async () => {
    const p = await phone();
    await p.db.settings.put({ key: 'x', value: 1 });
    await p.raw.people.put({
      id: newId(),
      ownerId: USER,
      name: 'Ravi',
      upiId: null,
      isSelf: false,
      lastUsedAt: null,
    });
    expect(await pendingCount(p.db)).toBe(0);
  });

  it('lets screens see rows that arrive from the account', async () => {
    const p = await phone();
    const seen: number[] = [];
    const sub = liveQuery(() => p.db.people.count()).subscribe((n) => seen.push(n));
    await new Promise((r) => setTimeout(r, 20));
    await p.raw.people.put({
      id: newId(),
      ownerId: USER,
      name: 'Ravi',
      upiId: null,
      isSelf: false,
      lastUsedAt: null,
    });
    await new Promise((r) => setTimeout(r, 50));
    sub.unsubscribe();
    expect(seen.at(-1)).toBe(1);
  });
});

describe('signing in', () => {
  it('gives bills made with no account to the account and sends them', async () => {
    const p = await phone();
    const { billId } = await makeBill(p);
    expect((await p.db.bills.get(billId))?.ownerId).toBe(LOCAL_OWNER_ID);

    const report = await signIn(p);
    expect((await p.db.bills.get(billId))?.ownerId).toBe(USER);
    expect(report.sent).toBe(9);
    expect(await pendingCount(p.db)).toBe(0);
    const [bill] = server.live('bills');
    expect(bill).toMatchObject({ id: billId, owner_id: USER, restaurant: 'Dosa Corner' });
    expect(server.live('bill_lines').map((l) => l.amount_paise)).toEqual(
      expect.arrayContaining([24050, 601]),
    );
  });
});

describe('offline changes', () => {
  it('stay queued while offline and sync when back online', async () => {
    const p = await phone();
    await signIn(p);
    server.offline = true;
    const { billId } = await makeBill(p, 'Offline Cafe');
    await expect(sync(p)).rejects.toBeInstanceOf(RemoteError);
    expect(await pendingCount(p.db)).toBeGreaterThan(0);
    expect(server.live('bills')).toHaveLength(0);

    server.offline = false;
    await sync(p);
    expect(await pendingCount(p.db)).toBe(0);
    expect(server.live('bills').map((b) => b.id)).toEqual([billId]);
  });
});

describe('two phones', () => {
  it('end up with the same bills, one "you" and one of each friend', async () => {
    const a = await phone();
    const b = await phone();
    const first = await makeBill(a, 'Dosa Corner');
    await signIn(a);
    // The second phone was used before signing in, with its own "you" and its own Asha.
    const second = await makeBill(b, 'Chai Point');
    await signIn(b);
    await sync(a);

    for (const p of [a, b]) {
      const people = await p.db.people.toArray();
      expect(people.filter((x) => x.isSelf)).toHaveLength(1);
      expect(people.filter((x) => x.name === 'Asha')).toHaveLength(1);
      const bills = await p.db.bills.toArray();
      expect(bills.map((x) => x.restaurant).sort()).toEqual(['Chai Point', 'Dosa Corner']);
      const self = people.find((x) => x.isSelf);
      expect(bills.every((x) => x.payerPersonId === self?.id)).toBe(true);
      // Each bill still has its two people, and both still have the dosa.
      for (const id of [first.billId, second.billId]) {
        const loaded = await loadBill(p.db, id);
        expect(loaded?.people.map((x) => x.name).sort()).toEqual(['', 'Asha']);
        expect(loaded?.assignments).toHaveLength(2);
      }
    }
    expect(await pendingCount(a.db)).toBe(0);
    expect(await pendingCount(b.db)).toBe(0);
  });

  it('share paid ticks, settled bills and forgotten friends', async () => {
    const a = await phone();
    const b = await phone();
    const { billId, asha } = await makeBill(a);
    await signIn(a);
    await signIn(b);

    expect(await setPersonPaid(a.db, billId, asha, true)).toBe('settled');
    await forgetFriend(a.db, asha);
    await sync(a);
    await sync(b);

    const bill = await loadBill(b.db, billId);
    expect(bill?.bill.status).toBe('settled');
    expect(bill?.people.find((x) => x.id === asha)?.paidAt).toMatch(/^2\d{3}-/);
    expect((await b.db.people.get(asha))?.forgotten).toBe(true);
  });

  it('keep what a friend paid before topping up on the phone that recorded it', async () => {
    const a = await phone();
    const { billId, asha } = await makeBill(a);
    await signIn(a);
    await setPersonPaid(a.db, billId, asha, true);
    const first = (await a.db.billPeople.get([billId, asha]))?.paidPaise ?? 0;
    const lines = (await loadBill(a.db, billId))?.lines ?? [];
    await saveLines(
      a.db,
      billId,
      lines.map((l) => ({ ...l, amountPaise: l.amountPaise * 2 })),
    );
    await setPersonPaid(a.db, billId, asha, true);
    // The second sync fetches the rows the first one sent.
    await sync(a);
    await sync(a);
    await setPersonPaid(a.db, billId, asha, false);
    expect((await a.db.billPeople.get([billId, asha]))?.paidPaise).toBe(first);
  });

  it('keep what a friend taken off the bill had paid on the phone that recorded it', async () => {
    const a = await phone();
    const { billId, asha } = await makeBill(a);
    await signIn(a);
    await setPersonPaid(a.db, billId, asha, true);
    await removePersonFromBill(a.db, billId, asha);
    await sync(a);
    await sync(a);
    await addPersonToBill(a.db, billId, 'Asha');
    expect((await a.db.billPeople.get([billId, asha]))?.paidAt).toMatch(/^2\d{3}-/);
  });

  it('share deleted bills, and bills brought back with Undo', async () => {
    const a = await phone();
    const b = await phone();
    const { billId } = await makeBill(a);
    await signIn(a);
    await signIn(b);
    expect(await b.db.bills.get(billId)).toBeDefined();

    const snapshot = await deleteBill(a.db, billId);
    await sync(a);
    await sync(b);
    expect(await b.db.bills.get(billId)).toBeUndefined();
    expect(await b.db.billLines.where('billId').equals(billId).count()).toBe(0);

    if (snapshot) await restoreBill(a.db, snapshot);
    await sync(a);
    await sync(b);
    const back = await loadBill(b.db, billId);
    expect(back?.lines).toHaveLength(2);
    expect(back?.assignments).toHaveLength(2);
  });

  it('keep an unsent change on this phone over an older one from the account', async () => {
    const a = await phone();
    const b = await phone();
    const { billId } = await makeBill(a);
    await signIn(a);
    await signIn(b);

    await saveBillDetails(a.db, billId, { restaurant: 'From A', billedAt: '2026-12-18' });
    await saveBillDetails(b.db, billId, { restaurant: 'From B', billedAt: '2026-12-18' });
    await sync(a);
    await sync(b);
    await sync(a);
    expect((await a.db.bills.get(billId))?.restaurant).toBe('From B');
    expect((await b.db.bills.get(billId))?.restaurant).toBe('From B');
  });

  it('bring a bill back whole when it was paid on one phone and deleted on the other', async () => {
    const a = await phone();
    const b = await phone();
    const { billId, asha } = await makeBill(a);
    await signIn(a);
    await signIn(b);
    const before = await loadBill(b.db, billId);

    await deleteBill(a.db, billId);
    await setPersonPaid(b.db, billId, asha, true);
    await sync(a);
    await sync(b);
    await sync(a);
    for (const p of [a, b]) {
      const bill = await loadBill(p.db, billId);
      expect(bill?.lines).toEqual(before?.lines);
      expect(bill?.assignments).toHaveLength(2);
      expect(bill?.people.map((x) => x.paidAt !== null)).toEqual([false, true]);
      expect(bill?.bill.status).toBe('settled');
    }
  });

  it('keep someone on the bill who was taken off on one phone and given an item on the other', async () => {
    const a = await phone();
    const b = await phone();
    const { billId, asha, selfId } = await makeBill(a);
    await signIn(a);
    await signIn(b);

    const [dosa] = (await loadBill(b.db, billId))?.lines ?? [];
    if (!dosa) throw new Error('line missing');
    await removePersonFromBill(a.db, billId, asha);
    await setLineAssignees(b.db, billId, dosa.id, []);
    await setLineAssignees(b.db, billId, dosa.id, [asha]);
    await sync(a);
    await sync(b);
    await sync(a);
    for (const p of [a, b]) {
      const bill = await loadBill(p.db, billId);
      expect(bill?.people.map((x) => x.id)).toEqual([selfId, asha]);
      expect(bill?.assignments.map((x) => x.personId)).toEqual([asha]);
    }
  });

  it('settle a bill when two friends were ticked off on different phones', async () => {
    const a = await phone();
    const b = await phone();
    const { billId, asha } = await makeBill(a);
    const ravi = await addPersonToBill(a.db, billId, 'Ravi');
    const [dosa] = (await loadBill(a.db, billId))?.lines ?? [];
    if (!dosa) throw new Error('line missing');
    await setLineAssignees(a.db, billId, dosa.id, [asha, ravi]);
    await signIn(a);
    await signIn(b);
    await setPersonPaid(a.db, billId, asha, true);
    await setPersonPaid(b.db, billId, ravi, true);
    await sync(a);
    await sync(b);
    await sync(a);
    for (const p of [a, b]) expect((await p.db.bills.get(billId))?.status).toBe('settled');
  });

  it('never see another account', async () => {
    const a = await phone();
    const b = await phone();
    await makeBill(a);
    await signIn(a, USER);
    await signIn(b, OTHER);
    expect(await b.db.bills.count()).toBe(0);
  });
});

describe('refused rows', () => {
  it('stay queued without holding up the rest', async () => {
    const p = await phone();
    const { billId } = await makeBill(p);
    server.refuse = (_table, row) => (row.name === 'CGST' ? 'bad line' : null);
    const report = await signIn(p);
    expect(report.refused).toBe(1);
    expect(await refusedCount(p.db)).toBe(1);
    expect(server.live('bill_lines').map((l) => l.name)).toEqual(['Masala Dosa']);
    expect(server.live('bills').map((b) => b.id)).toEqual([billId]);

    server.refuse = () => null;
    await sync(p);
    expect(await pendingCount(p.db)).toBe(0);
  });

  it('a row changed while being sent is sent again', async () => {
    const p = await phone();
    const { billId } = await makeBill(p);
    let once = false;
    server.beforeUpsert = async (table) => {
      if (table !== 'bills' || once) return;
      once = true;
      await saveBillDetails(p.db, billId, { restaurant: 'Changed', billedAt: '2026-12-18' });
    };
    await signIn(p);
    expect(await p.db.outbox.get(outboxId('bills', billId))).toBeDefined();
    await sync(p);
    expect(server.live('bills')[0]?.restaurant).toBe('Changed');
  });
});

describe('photos', () => {
  async function addPhoto({ db }: SyncDbs, billId: string) {
    const id = newId();
    await db.photos.add({
      id,
      billId,
      bytes: new Uint8Array([1, 2, 3]).buffer,
      type: 'image/jpeg',
      width: 10,
      height: 20,
      ocr: null,
      createdAt: '2026-12-18T10:00:00.000Z',
    });
    await db.bills.update(billId, { photoId: id });
    return id;
  }

  it('stay on the phone unless photo backup is on', async () => {
    const a = await phone();
    const { billId } = await makeBill(a);
    const photoId = await addPhoto(a, billId);
    await signIn(a);
    expect(server.photos.size).toBe(0);
    expect(server.live('photos')).toHaveLength(0);
    expect(await pendingCount(a.db)).toBe(0);

    await setPhotoBackup(a.db, server.remoteFor(USER), true);
    await sync(a, USER, true);
    expect([...server.photos.keys()]).toEqual([photoPath(USER, photoId)]);

    const b = await phone();
    await signIn(b);
    const copy = await b.db.photos.get(photoId);
    expect(new Uint8Array(copy?.bytes ?? new ArrayBuffer(0))).toEqual(new Uint8Array([1, 2, 3]));

    await setPhotoBackup(a.db, server.remoteFor(USER), false);
    expect(server.photos.size).toBe(0);
    await sync(b);
    expect(await b.db.photos.get(photoId)).toBeDefined();
  });

  it('are removed from the account with their bill', async () => {
    const a = await phone();
    const { billId } = await makeBill(a);
    await addPhoto(a, billId);
    await signIn(a, USER, true);
    expect(server.photos.size).toBe(1);
    await deleteBill(a.db, billId);
    await sync(a);
    expect(server.photos.size).toBe(0);
  });
});

describe('merging and signing out', () => {
  it('merges nothing when there are no duplicates', async () => {
    const p = await phone();
    await makeBill(p);
    expect(await mergeDuplicatePeople(p.db)).toBe(0);
  });

  it('empties the phone', async () => {
    const p = await phone();
    await makeBill(p);
    await clearLocalData(p.raw);
    expect(await p.db.bills.count()).toBe(0);
    expect(await p.db.people.count()).toBe(0);
    expect(await pendingCount(p.db)).toBe(0);
  });
});
