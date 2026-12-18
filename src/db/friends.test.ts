import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../lib/ids.ts';
import { NoDuesDB } from './schema.ts';
import { addPersonToBill, createDraftBill, loadBill, savedFriends } from './bills.ts';
import { FriendNameTaken, forgetFriend, rememberFriend, updateFriend } from './friends.ts';

let db: NoDuesDB;

beforeEach(async () => {
  db = new NoDuesDB(`test-${newId()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe('saved friends', () => {
  it('can be renamed and given a UPI ID, but not two of the same name', async () => {
    const billId = await createDraftBill(db);
    const asha = await addPersonToBill(db, billId, 'Asha');
    await addPersonToBill(db, billId, 'Ravi');

    await updateFriend(db, asha, { name: '  Asha   K ', upiId: 'asha@okaxis' });
    expect(await db.people.get(asha)).toMatchObject({ name: 'Asha K', upiId: 'asha@okaxis' });

    await expect(updateFriend(db, asha, { name: 'ravi', upiId: null })).rejects.toBeInstanceOf(
      FriendNameTaken,
    );
    await expect(updateFriend(db, asha, { name: ' ', upiId: null })).rejects.toThrow();
  });

  it('leave the list when forgotten, stay on past bills, and come back', async () => {
    const billId = await createDraftBill(db);
    const asha = await addPersonToBill(db, billId, 'Asha');

    await forgetFriend(db, asha);
    expect(await savedFriends(db)).toEqual([]);
    expect((await loadBill(db, billId))?.people.map((p) => p.name)).toContain('Asha');

    await rememberFriend(db, asha);
    expect((await savedFriends(db)).map((p) => p.id)).toEqual([asha]);

    // Adding a forgotten friend to a new bill brings them back too.
    await forgetFriend(db, asha);
    const next = await createDraftBill(db);
    expect(await addPersonToBill(db, next, 'asha')).toBe(asha);
    expect((await savedFriends(db)).map((p) => p.id)).toEqual([asha]);
  });

  it('can take a forgotten friend’s name', async () => {
    const billId = await createDraftBill(db);
    const old = await addPersonToBill(db, billId, 'Asha');
    const ravi = await addPersonToBill(db, billId, 'Ravi');
    await forgetFriend(db, old);
    await updateFriend(db, ravi, { name: 'Asha', upiId: null });
    expect((await db.people.get(ravi))?.name).toBe('Asha');
    const next = await createDraftBill(db);
    expect(await addPersonToBill(db, next, 'Asha')).toBe(ravi);
  });
});
