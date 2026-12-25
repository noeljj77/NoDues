import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addPersonToBill,
  createDraftBill,
  getSelf,
  loadBill,
  removePersonFromBill,
  saveLines,
  saveUnfinished,
  setBillStatus,
  setLineAssignees,
  setPersonPaid,
  updateSelf,
} from '../db/bills.ts';
import { NoDuesDB } from '../db/schema.ts';
import { newId } from '../lib/ids.ts';
import {
  billsToRemindAbout,
  createBackup,
  lastBackupAt,
  markBackedUp,
  openBackup,
  REMIND_AFTER_MS,
  restoreBackup,
  snoozeReminder,
} from './backup.ts';
import { BackupError, DATA_FILE, parseBackup } from './format.ts';
import { crc32, ZipReader, ZipWriter } from './zip.ts';

let phone: NoDuesDB;
let other: NoDuesDB;

beforeEach(() => {
  phone = new NoDuesDB(`test-${newId()}`);
  other = new NoDuesDB(`test-${newId()}`);
});
afterEach(async () => {
  await Promise.all([phone.delete(), other.delete()]);
});

const PHOTO = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);

/** A bill Bea shared and paid for, with a photo and a line still being typed. */
async function makeBill(db: NoDuesDB, friend = 'Bea') {
  await updateSelf(db, { name: 'Noel', upiId: 'noel@okaxis' });
  const billId = await createDraftBill(db);
  const friendId = await addPersonToBill(db, billId, friend);
  const lineId = newId();
  await saveLines(db, billId, [
    {
      id: lineId,
      kind: 'item',
      name: 'Dosa',
      qty: 1,
      unitPaise: 24550,
      amountPaise: 24550,
      confidence: 1,
      bbox: null,
      source: 'manual',
    },
  ]);
  await setLineAssignees(db, billId, lineId, [friendId]);
  await setBillStatus(db, billId, 'sent');
  await setPersonPaid(db, billId, friendId, true);
  const photoId = newId();
  await db.photos.add({
    id: photoId,
    billId,
    bytes: PHOTO.slice().buffer,
    type: 'image/jpeg',
    width: 10,
    height: 20,
    ocr: null,
    createdAt: new Date().toISOString(),
  });
  await db.bills.update(billId, { photoId });
  await saveUnfinished(db, billId, [
    {
      index: 1,
      line: { id: newId(), kind: 'item', name: 'Tea', qty: 1, price: '', negative: false },
    },
  ]);
  return { billId, friendId, photoId };
}

const copy = async (from: NoDuesDB, to: NoDuesDB) =>
  restoreBackup(to, await openBackup(to, (await createBackup(from)).file));

describe('backup and restore', () => {
  it('brings everything back on a new phone', async () => {
    const { billId, photoId } = await makeBill(phone);
    expect(await copy(phone, other)).toEqual({ added: 1, alreadyHere: 0, photosMissing: 0 });
    expect(await loadBill(other, billId)).toMatchObject((await loadBill(phone, billId)) ?? {});
    const photo = await other.photos.get(photoId);
    expect(new Uint8Array(photo?.bytes ?? new ArrayBuffer(0))).toEqual(PHOTO);
    expect(await getSelf(other)).toMatchObject({ name: 'Noel', upiId: 'noel@okaxis' });
    expect(await lastBackupAt(other)).not.toBeNull();
  });

  it('keeps what a friend paid before topping up', async () => {
    const { billId, friendId } = await makeBill(phone);
    const [line] = (await loadBill(phone, billId))?.lines ?? [];
    if (!line) throw new Error('no line');
    await saveLines(phone, billId, [{ ...line, unitPaise: 30000, amountPaise: 30000 }]);
    await setPersonPaid(phone, billId, friendId, true);
    await copy(phone, other);
    await setPersonPaid(other, billId, friendId, false);
    expect(await other.billPeople.get([billId, friendId])).toMatchObject({ paidPaise: 24550 });
  });

  it('keeps what a friend taken off the bill had paid', async () => {
    const { billId, friendId } = await makeBill(phone);
    await removePersonFromBill(phone, billId, friendId);
    // The same friend, saved on the other phone under another id.
    const bea = await addPersonToBill(other, await createDraftBill(other), 'Bea');
    await copy(phone, other);
    expect(await addPersonToBill(other, billId, 'Bea')).toBe(bea);
    expect(await other.billPeople.get([billId, bea])).toMatchObject({ paidPaise: 24550 });
  });

  it('changes nothing when restored where it came from, or twice', async () => {
    const { billId } = await makeBill(phone);
    const { file } = await createBackup(phone);
    await phone.bills.update(billId, { title: 'Changed since' });
    const before = await loadBill(phone, billId);
    for (let i = 0; i < 2; i++) {
      const result = await restoreBackup(phone, await openBackup(phone, file));
      expect(result).toMatchObject({ added: 0, alreadyHere: 1 });
    }
    expect(await loadBill(phone, billId)).toEqual(before);
    expect(await phone.people.count()).toBe(2);
    expect(await phone.billLines.count()).toBe(1);
  });

  it('brings back a deleted bill', async () => {
    const { billId } = await makeBill(phone);
    const { file } = await createBackup(phone);
    await phone.bills.delete(billId);
    await phone.billLines.clear();
    await phone.billPeople.clear();
    await phone.assignments.clear();
    await phone.photos.clear();
    expect(await restoreBackup(phone, await openBackup(phone, file))).toMatchObject({ added: 1 });
    expect((await loadBill(phone, billId))?.lines).toHaveLength(1);
  });

  it('joins the same friend and owner rather than duplicating them', async () => {
    const { billId } = await makeBill(phone);
    const mine = await makeBill(other, ' bea ');
    await copy(phone, other);
    expect(await other.people.count()).toBe(2);
    const restored = await loadBill(other, billId);
    expect(restored?.people.map((p) => p.id)).toContain(mine.friendId);
    expect(restored?.bill.payerPersonId).toBe((await getSelf(other)).id);
    expect(restored?.assignments[0]?.personId).toBe(mine.friendId);
  });

  it('never points someone else’s bills at this phone’s owner', async () => {
    const { billId } = await makeBill(phone);
    await updateSelf(other, { name: 'Asha', upiId: 'asha@okicici' });
    await copy(phone, other);
    const restored = await loadBill(other, billId);
    const payer = restored?.people.find((p) => p.id === restored.bill.payerPersonId);
    expect(payer).toMatchObject({ name: 'Noel', upiId: 'noel@okaxis', isSelf: false });
    expect(await getSelf(other)).toMatchObject({ name: 'Asha', upiId: 'asha@okicici' });
  });

  it('keeps apart a friend with the same name and another UPI ID, off the Friends list', async () => {
    const a = await makeBill(phone);
    const b = await makeBill(other);
    await phone.people.update(a.friendId, { upiId: 'bea@old' });
    await other.people.update(b.friendId, { upiId: 'bea@new' });
    await copy(phone, other);
    expect(await other.people.get(b.friendId)).toMatchObject({ upiId: 'bea@new' });
    expect(await other.people.get(a.friendId)).toMatchObject({ upiId: 'bea@old', forgotten: true });
  });

  it('adds a bill without its photo when the photo is damaged', async () => {
    const { billId } = await makeBill(phone);
    const bytes = new Uint8Array(await (await createBackup(phone)).file.arrayBuffer());
    // Inside the photo, which comes first.
    bytes.fill(0, 1000, 1100);
    const result = await restoreBackup(other, await openBackup(other, new Blob([bytes])));
    expect(result).toEqual({ added: 1, alreadyHere: 0, photosMissing: 1 });
    expect((await other.bills.get(billId))?.photoId).toBeNull();
  });

  it('makes a readable file from an empty phone', async () => {
    expect(await copy(phone, other)).toEqual({ added: 0, alreadyHere: 0, photosMissing: 0 });
  });
});

describe('unusable files', () => {
  it('refuses files that aren’t backups, or are cut short', async () => {
    await makeBill(phone);
    const { file } = await createBackup(phone);
    const zip = new ZipWriter();
    zip.add('holiday.txt', new TextEncoder().encode('hi'));
    for (const bad of [
      new Blob([]),
      new Blob(['hello there, not a zip at all']),
      zip.finish(),
      file.slice(0, file.size - 40),
      file.slice(200),
    ]) {
      await expect(openBackup(other, bad)).rejects.toThrow(BackupError);
    }
    expect(await other.people.count()).toBe(0);
  });

  it('refuses bad money, missing people and newer versions', async () => {
    await makeBill(phone);
    const reader = await ZipReader.open((await createBackup(phone)).file);
    const text = new TextDecoder().decode((await reader.read(DATA_FILE)) ?? undefined);
    expect(() => parseBackup(text)).not.toThrow();
    for (const [from, to] of [
      ['"amountPaise":24550', '"amountPaise":245.5'],
      ['"amountPaise":24550', '"amountPaise":"24550"'],
      ['"shares":1', '"shares":0'],
      ['"payerPersonId":"', '"payerPersonId":"x'],
      ['"version":1', '"version":2'],
      ['"app":"NoDues"', '"app":"Other"'],
    ] as const) {
      expect(text).toContain(from);
      expect(() => parseBackup(text.replace(from, to))).toThrow(BackupError);
    }
  });
});

describe('zip', () => {
  it('uses the standard checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('reads compressed files', async () => {
    const text = 'the same words again and again '.repeat(50);
    const packed = new Uint8Array(
      await new Response(
        new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw')),
      ).arrayBuffer(),
    );
    const zip = new ZipWriter();
    zip.add('a.txt', packed);
    const bytes = new Uint8Array(await zip.finish().arrayBuffer());
    // Mark the entry as compressed, with the checksum of the original.
    const view = new DataView(bytes.buffer);
    const central = 30 + 5 + packed.length;
    view.setUint16(central + 10, 8, true);
    view.setUint32(central + 16, crc32(new TextEncoder().encode(text)), true);
    const reader = await ZipReader.open(new Blob([bytes]));
    expect(new TextDecoder().decode((await reader.read('a.txt')) ?? undefined)).toBe(text);
  });
});

describe('reminder', () => {
  it('speaks up two weeks after a bill changed, until backed up or put off', async () => {
    expect(await billsToRemindAbout(phone)).toBe(0);
    await makeBill(phone);
    const now = Date.now();
    const later = now + REMIND_AFTER_MS + 1000;
    expect(await billsToRemindAbout(phone, now)).toBe(0);
    expect(await billsToRemindAbout(phone, later)).toBe(1);
    await snoozeReminder(phone, new Date(later));
    expect(await billsToRemindAbout(phone, later + 1000)).toBe(0);
    expect(await billsToRemindAbout(phone, later + REMIND_AFTER_MS)).toBe(1);
    await markBackedUp(phone, new Date(now + 1000).toISOString());
    expect(await billsToRemindAbout(phone, later + REMIND_AFTER_MS)).toBe(0);
  });
});
