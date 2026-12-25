import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../lib/ids.ts';
import { splitBill } from '../split/splitBill.ts';
import { NoDuesDB } from './schema.ts';
import {
  addPersonToBill,
  createScannedBill,
  adjustShares,
  billTitle,
  createDraftBill,
  deleteBill,
  finishDraft,
  getSelf,
  listOpenBills,
  loadBill,
  purgeEmptyDrafts,
  listSettledBills,
  removePersonFromBill,
  restoreBill,
  restoreLineAssignments,
  restorePerson,
  setPersonPaid,
  saveUnfinished,
  stillOwes,
  saveBillDetails,
  saveLines,
  savedFriends,
  setBillStatus,
  setLineAssignees,
  setShares,
  settleFinishedBills,
  toggleAssignees,
  toSplitInput,
  updateSelf,
  type DraftLine,
} from './bills.ts';

let db: NoDuesDB;

beforeEach(async () => {
  db = new NoDuesDB(`test-${newId()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function item(name: string, qty: number, unitPaise: number): DraftLine {
  return {
    id: newId(),
    kind: 'item',
    name,
    qty,
    unitPaise,
    amountPaise: qty * unitPaise,
    confidence: 1,
    bbox: null,
    source: 'manual',
  };
}

function charge(kind: DraftLine['kind'], name: string, amountPaise: number): DraftLine {
  return { ...item(name, 1, amountPaise), kind, unitPaise: null };
}

async function load(billId: string) {
  const loaded = await loadBill(db, billId);
  if (!loaded) throw new Error('bill missing');
  return loaded;
}

describe('the phone owner', () => {
  it('is created once and can be updated', async () => {
    const first = await getSelf(db);
    const again = await getSelf(db);
    expect(again.id).toBe(first.id);
    await updateSelf(db, { name: 'Arjun', upiId: 'arjun@okicici' });
    expect(await getSelf(db)).toMatchObject({
      name: 'Arjun',
      upiId: 'arjun@okicici',
      isSelf: true,
    });
  });
});

describe('bills', () => {
  it('start as drafts paid by the phone owner, who comes first', async () => {
    const billId = await createDraftBill(db, new Date(2026, 11, 18, 20));
    const self = await getSelf(db);
    const { bill, people, lines } = await load(billId);
    expect(bill).toMatchObject({ status: 'draft', payerPersonId: self.id, restaurant: null });
    expect(people.map((p) => p.id)).toEqual([self.id]);
    expect(lines).toEqual([]);
  });

  it('are titled by restaurant, or by date', async () => {
    const billId = await createDraftBill(db, new Date(2026, 11, 18, 20));
    expect(billTitle((await load(billId)).bill)).toBe('Bill on 18 Dec');
    await saveBillDetails(db, billId, {
      restaurant: '  Barbeque Nation ',
      billedAt: new Date(2026, 11, 18).toISOString(),
    });
    expect(billTitle((await load(billId)).bill)).toBe('Barbeque Nation');
  });

  it('save lines in order and drop assignments of removed lines', async () => {
    const billId = await createDraftBill(db);
    const self = await getSelf(db);
    const naan = item('Butter Naan', 3, 6000);
    const dal = item('Dal Makhani', 1, 26000);
    await saveLines(db, billId, [naan, dal]);
    await setShares(db, billId, naan.id, self.id, 2);
    await setShares(db, billId, dal.id, self.id, 1);

    await saveLines(db, billId, [dal, charge('tax', 'CGST', 650)]);
    const { lines, assignments } = await load(billId);
    expect(lines.map((l) => [l.name, l.position])).toEqual([
      ['Dal Makhani', 0],
      ['CGST', 1],
    ]);
    expect(assignments.map((a) => a.lineId)).toEqual([dal.id]);
  });

  it('drop assignments when an item becomes a charge', async () => {
    const billId = await createDraftBill(db);
    const self = await getSelf(db);
    const sc = item('Service', 1, 5000);
    await saveLines(db, billId, [sc]);
    await setShares(db, billId, sc.id, self.id, 1);
    await saveLines(db, billId, [{ ...sc, kind: 'service' }]);
    expect((await load(billId)).assignments).toEqual([]);
  });

  it('list open bills with their totals, newest first, and leave out settled ones', async () => {
    const a = await createDraftBill(db);
    await saveLines(db, a, [item('Tea', 2, 2000)]);
    const b = await createDraftBill(db);
    await saveLines(db, b, [item('Coffee', 1, 15000), charge('discount', 'Discount', -1500)]);
    const c = await createDraftBill(db);
    await setBillStatus(db, c, 'settled');

    const open = await listOpenBills(db);
    expect(open.map((s) => [s.bill.id, s.totalPaise, s.peopleCount])).toEqual([
      [b, 13500, 1],
      [a, 4000, 1],
    ]);
  });

  it('show the total as typed while a line is being changed, not the old one', async () => {
    const billId = await createDraftBill(db);
    const tea = item('Tea', 1, 30000);
    const gst = charge('tax', 'GST', 3000);
    await saveLines(db, billId, [tea, gst]);
    const typing = { id: gst.id, kind: 'tax' as const, name: 'GST', qty: 1, negative: false };
    await saveUnfinished(db, billId, [{ index: 1, line: { ...typing, price: '' } }]);
    expect((await listOpenBills(db)).map((s) => s.totalPaise)).toEqual([30000]);
    await saveUnfinished(db, billId, [{ index: 1, line: { ...typing, name: '', price: '50' } }]);
    expect((await listOpenBills(db)).map((s) => s.totalPaise)).toEqual([35000]);
  });

  it('keep a scanned bill even when nothing was found on it', async () => {
    const scanned = await createScannedBill(
      db,
      { blob: new Blob(['jpeg']), width: 1200, height: 1600 },
      { engine: 'paddle', lines: [], angle: -4, width: 1200, height: 1600, ms: 2100 },
      {
        restaurant: null,
        lines: [],
        billedOn: null,
        printedSubtotalPaise: null,
        printedTotalPaise: null,
      },
    );
    expect((await listOpenBills(db)).map((s) => s.bill.id)).toEqual([scanned]);
    expect(await purgeEmptyDrafts(db)).toBe(0);
    const bill = await db.bills.get(scanned);
    if (!bill) throw new Error('bill not saved');
    expect(bill.ocrEngine).toBe('paddle');
    const photo = bill.photoId ? await db.photos.get(bill.photoId) : undefined;
    expect(photo).toMatchObject({ billId: scanned, width: 1200, ocr: { angle: -4 } });
    expect(new TextDecoder().decode(photo?.bytes)).toBe('jpeg');
    await deleteBill(db, scanned);
    expect(await db.photos.count()).toBe(0);
  });

  it('use the date printed on a scanned bill, unless it cannot be right', async () => {
    const now = new Date('2026-12-22T21:00:00');
    const dayFor = async (billedOn: string | null) => {
      const id = await createScannedBill(
        db,
        { blob: new Blob(['jpeg']), width: 1200, height: 1600 },
        { engine: 'paddle', lines: [], angle: 0, width: 1200, height: 1600, ms: 2100 },
        {
          restaurant: null,
          lines: [],
          billedOn,
          printedSubtotalPaise: null,
          printedTotalPaise: null,
        },
        now,
      );
      return new Date((await load(id)).bill.billedAt).toDateString();
    };
    expect(await dayFor('2026-12-18')).toBe('Fri Dec 18 2026');
    expect(await dayFor('2027-12-18')).toBe(now.toDateString());
    expect(await dayFor('2016-12-18')).toBe(now.toDateString());
    expect(await dayFor(null)).toBe(now.toDateString());
  });

  it('save what was read off a scanned bill as its lines', async () => {
    const box = { x: 0.1, y: 0.3, w: 0.8, h: 0.02 };
    const scanned = await createScannedBill(
      db,
      { blob: new Blob(['jpeg']), width: 1200, height: 1600 },
      { engine: 'paddle', lines: [], angle: 0, width: 1200, height: 1600, ms: 2100 },
      {
        restaurant: 'Hotel Annapurna',
        billedOn: null,
        printedSubtotalPaise: 44000,
        printedTotalPaise: 46200,
        lines: [
          {
            kind: 'item',
            name: 'Paneer Tikka',
            qty: 2,
            unitPaise: 22000,
            amountPaise: 44000,
            confidence: 0.98,
            bbox: box,
            flags: [],
          },
          {
            kind: 'tax',
            name: 'GST 5%',
            qty: 1,
            unitPaise: null,
            amountPaise: 2200,
            confidence: 0.6,
            bbox: null,
            flags: ['number'],
          },
        ],
      },
    );
    const loaded = await loadBill(db, scanned);
    expect(loaded?.bill).toMatchObject({
      restaurant: 'Hotel Annapurna',
      title: 'Hotel Annapurna',
      printedTotalPaise: 46200,
    });
    expect(
      loaded?.lines.map((l) => [l.position, l.kind, l.name, l.amountPaise, l.confidence, l.source]),
    ).toEqual([
      [0, 'item', 'Paneer Tikka', 44000, 0.98, 'ocr'],
      [1, 'tax', 'GST 5%', 2200, 0.6, 'ocr'],
    ]);
    expect(loaded?.lines[0]?.bbox).toEqual(box);
  });

  it('hide and clear drafts that were left empty', async () => {
    const empty = await createDraftBill(db);
    const typed = await createDraftBill(db);
    await saveLines(db, typed, [item('Tea', 1, 2000)]);
    const withFriend = await createDraftBill(db);
    await addPersonToBill(db, withFriend, 'Bea');
    const named = await createDraftBill(db);
    await saveBillDetails(db, named, { restaurant: 'Barbeque Nation', billedAt: '2026-12-18' });
    const typing = await createDraftBill(db);
    await saveUnfinished(db, typing, [
      {
        index: 0,
        line: { id: newId(), kind: 'item', name: 'Naan', qty: 1, price: '', negative: false },
      },
    ]);
    const keep = await createDraftBill(db);

    expect((await listOpenBills(db)).map((s) => s.bill.id).sort()).toEqual(
      [typed, withFriend, named, typing].sort(),
    );
    expect(await purgeEmptyDrafts(db, keep)).toBe(1);
    expect(await loadBill(db, empty)).toBeUndefined();
    expect(await loadBill(db, keep)).toBeDefined();
    expect(await loadBill(db, typed)).toBeDefined();
    expect(await loadBill(db, named)).toBeDefined();
    expect((await loadBill(db, typing))?.unfinished).toHaveLength(1);
  });

  it('delete everything belonging to a bill', async () => {
    const billId = await createDraftBill(db);
    const tea = item('Tea', 1, 2000);
    await saveLines(db, billId, [tea]);
    await setShares(db, billId, tea.id, (await getSelf(db)).id, 1);
    const before = await load(billId);
    const snapshot = await deleteBill(db, billId);
    expect(await loadBill(db, billId)).toBeUndefined();
    expect(await db.billLines.count()).toBe(0);
    expect(await db.billPeople.count()).toBe(0);
    expect(await db.assignments.count()).toBe(0);

    // Undo puts all of it back.
    if (!snapshot) throw new Error('nothing deleted');
    await restoreBill(db, snapshot);
    expect(await load(billId)).toEqual(before);
    expect(await deleteBill(db, 'no-such-bill')).toBeNull();
  });
});

describe('paying back', () => {
  /** A ₹90 bill shared by you, Asha and Ravi. Zoya is there but had nothing. */
  async function billForFour() {
    const billId = await createDraftBill(db);
    const pizza = item('Pizza', 1, 9000);
    await saveLines(db, billId, [pizza]);
    const asha = await addPersonToBill(db, billId, 'Asha');
    const ravi = await addPersonToBill(db, billId, 'Ravi');
    const zoya = await addPersonToBill(db, billId, 'Zoya');
    const self = (await getSelf(db)).id;
    await setLineAssignees(db, billId, pizza.id, [self, asha, ravi]);
    await setBillStatus(db, billId, 'sent');
    return { billId, pizza, asha, ravi, zoya };
  }
  const status = async (billId: string) => (await load(billId)).bill.status;

  it('settles the bill once everyone who owes has paid, and reopens it if unticked', async () => {
    const { billId, asha, ravi } = await billForFour();
    // Zoya owes nothing, so she isn't waited for.
    expect(await setPersonPaid(db, billId, asha, true)).toBe('sent');
    expect((await load(billId)).people.find((p) => p.id === asha)).toMatchObject({
      paidAt: expect.any(String) as string,
      paidPaise: 3000,
    });
    expect(await setPersonPaid(db, billId, ravi, true)).toBe('settled');
    expect((await listOpenBills(db)).map((s) => s.bill.id)).toEqual([]);
    expect((await listSettledBills(db)).map((s) => s.bill.id)).toEqual([billId]);

    expect(await setPersonPaid(db, billId, ravi, false)).toBe('sent');
    expect((await load(billId)).people.find((p) => p.id === ravi)?.paidAt).toBeNull();
    expect(await listSettledBills(db)).toEqual([]);
  });

  it('settles a bill where nobody owes anything, and reopens it when someone does', async () => {
    const billId = await createDraftBill(db);
    const tea = item('Tea', 1, 15000);
    await saveLines(db, billId, [tea]);
    const asha = await addPersonToBill(db, billId, 'Asha');
    const self = (await getSelf(db)).id;
    await setLineAssignees(db, billId, tea.id, [self]);
    expect(await status(billId)).toBe('draft');
    await finishDraft(db, billId);
    expect(await status(billId)).toBe('settled');

    await setLineAssignees(db, billId, tea.id, [self, asha]);
    expect(await status(billId)).toBe('sent');
    // Nobody can be said to owe nothing while an item has no one, or there are no items.
    await setLineAssignees(db, billId, tea.id, []);
    expect(await status(billId)).toBe('sent');
    await saveLines(db, billId, []);
    expect(await status(billId)).toBe('sent');
  });

  it('settles bills left waiting with nothing to pay, and no others', async () => {
    const { billId: owed } = await billForFour();
    const stuck = await createDraftBill(db);
    const tea = item('Tea', 1, 15000);
    await saveLines(db, stuck, [tea]);
    await setLineAssignees(db, stuck, tea.id, [(await getSelf(db)).id]);
    const draft = await createDraftBill(db);
    await setBillStatus(db, stuck, 'sent');
    await settleFinishedBills(db);
    expect([await status(stuck), await status(owed), await status(draft)]).toEqual([
      'settled',
      'sent',
      'draft',
    ]);
  });

  it('reopens a settled bill when someone new owes, and settles it when they no longer do', async () => {
    const { billId, pizza, asha, ravi, zoya } = await billForFour();
    await setPersonPaid(db, billId, asha, true);
    await setPersonPaid(db, billId, ravi, true);
    await setShares(db, billId, pizza.id, zoya, 1);
    expect(await status(billId)).toBe('sent');
    await setShares(db, billId, pizza.id, zoya, 0);
    expect(await status(billId)).toBe('settled');
  });

  it('reopens a settled bill when a share goes up after it was paid', async () => {
    const { billId, pizza, asha, ravi } = await billForFour();
    await setPersonPaid(db, billId, asha, true);
    await setPersonPaid(db, billId, ravi, true);
    await saveLines(db, billId, [{ ...pizza, unitPaise: 12000, amountPaise: 12000 }]);
    expect(await status(billId)).toBe('sent');
    const paidAsha = (await load(billId)).people.find((p) => p.id === asha);
    if (!paidAsha) throw new Error('Asha is missing');
    expect(stillOwes(4000, paidAsha)).toBe(1000);
    // A lower share is still covered.
    await saveLines(db, billId, [{ ...pizza, unitPaise: 6000, amountPaise: 6000 }]);
    expect(await status(billId)).toBe('settled');
  });

  it('takes back only the top-up when someone who paid twice is marked as not paid', async () => {
    const { billId, pizza, asha } = await billForFour();
    const owed = async () => {
      const loaded = await load(billId);
      const person = loaded.people.find((p) => p.id === asha);
      const share = splitBill(toSplitInput(loaded)).people.find((p) => p.personId === asha);
      if (!person || !share) throw new Error('Asha is missing');
      return stillOwes(share.totalPaise, person);
    };
    const price = (amountPaise: number) =>
      saveLines(db, billId, [{ ...pizza, unitPaise: amountPaise, amountPaise }]);

    await setPersonPaid(db, billId, asha, true);
    await price(12000);
    await setPersonPaid(db, billId, asha, true);
    // A second tap on the button records nothing more.
    await setPersonPaid(db, billId, asha, true);
    await price(15000);
    await setPersonPaid(db, billId, asha, true);
    expect(await owed()).toBe(0);

    await setPersonPaid(db, billId, asha, false);
    expect(await owed()).toBe(1000);
    await setPersonPaid(db, billId, asha, false);
    expect(await owed()).toBe(2000);
    await setPersonPaid(db, billId, asha, false);
    expect(await owed()).toBe(5000);
  });

  it('lists settled bills newest meal first, with the friends on each', async () => {
    const paidBill = async (billedAt: string, friend: string) => {
      const billId = await createDraftBill(db, new Date(billedAt));
      const tea = item('Tea', 1, 2000);
      await saveLines(db, billId, [tea]);
      const id = await addPersonToBill(db, billId, friend);
      await setLineAssignees(db, billId, tea.id, [id]);
      await setPersonPaid(db, billId, id, true);
      return billId;
    };
    const older = await paidBill('2026-11-02T20:00:00', 'Bea');
    const newer = await paidBill('2026-12-10T20:00:00', 'Chetan');

    const settled = await listSettledBills(db);
    expect(settled.map((s) => [s.bill.id, s.friendNames])).toEqual([
      [newer, ['Chetan']],
      [older, ['Bea']],
    ]);
  });
});

describe('people on a bill', () => {
  it('are added in order and reuse saved friends by name', async () => {
    const first = await createDraftBill(db);
    const bea = await addPersonToBill(db, first, ' Bea ');
    await addPersonToBill(db, first, 'Chetan');

    const second = await createDraftBill(db);
    const beaAgain = await addPersonToBill(db, second, 'bea');
    expect(beaAgain).toBe(bea);
    expect(await addPersonToBill(db, second, 'BEA')).toBe(bea);
    expect((await load(second)).people.map((p) => p.name)).toEqual(['', 'Bea']);
    expect((await load(first)).people.map((p) => [p.name, p.position])).toEqual([
      ['', 0],
      ['Bea', 1],
      ['Chetan', 2],
    ]);
    expect((await savedFriends(db)).map((p) => p.name).sort()).toEqual(['Bea', 'Chetan']);
  });

  it('need a name', async () => {
    const billId = await createDraftBill(db);
    await expect(addPersonToBill(db, billId, '   ')).rejects.toThrow();
  });

  it('take their assignments with them when removed, but the payer stays', async () => {
    const billId = await createDraftBill(db);
    const self = await getSelf(db);
    const bea = await addPersonToBill(db, billId, 'Bea');
    const tea = item('Tea', 2, 2000);
    await saveLines(db, billId, [tea]);
    await setLineAssignees(db, billId, tea.id, [self.id, bea]);

    const before = await load(billId);
    const removed = await removePersonFromBill(db, billId, bea);
    const { people, assignments } = await load(billId);
    expect(people.map((p) => p.id)).toEqual([self.id]);
    expect(assignments.map((a) => a.personId)).toEqual([self.id]);
    await expect(removePersonFromBill(db, billId, self.id)).rejects.toThrow();

    // Undo puts them back in their place, with their share of the tea.
    if (!removed) throw new Error('nobody removed');
    await restorePerson(db, removed);
    const after = await load(billId);
    expect(after.people).toEqual(before.people);
    expect(after.assignments).toEqual(expect.arrayContaining(before.assignments));
    expect(after.assignments).toHaveLength(before.assignments.length);
  });

  it('have still paid if they are taken off and added again', async () => {
    const billId = await createDraftBill(db);
    const bea = await addPersonToBill(db, billId, 'Bea');
    const tea = item('Tea', 1, 2000);
    await saveLines(db, billId, [tea]);
    await setLineAssignees(db, billId, tea.id, [bea]);
    const paid = async () => (await db.billPeople.get([billId, bea]))?.paidPaise ?? null;

    await setPersonPaid(db, billId, bea, true);
    await removePersonFromBill(db, billId, bea);
    await addPersonToBill(db, billId, 'Bea');
    expect(await paid()).toBe(2000);

    // Marked as not paid since, so there is no payment to bring back.
    await setPersonPaid(db, billId, bea, false);
    await removePersonFromBill(db, billId, bea);
    await addPersonToBill(db, billId, 'Bea');
    expect(await paid()).toBeNull();

    // A payment on one bill says nothing about another.
    const other = await createDraftBill(db);
    await addPersonToBill(db, other, 'Bea');
    expect((await load(other)).people.map((p) => p.paidAt)).toEqual([null, null]);
  });

  it('get an item’s old assignments back on undo', async () => {
    const billId = await createDraftBill(db);
    const self = await getSelf(db);
    const bea = await addPersonToBill(db, billId, 'Bea');
    const tea = item('Tea', 2, 2000);
    await saveLines(db, billId, [tea]);
    await setShares(db, billId, tea.id, self.id, 1);
    await setShares(db, billId, tea.id, bea, 3);
    const before = (await load(billId)).assignments;

    await setLineAssignees(db, billId, tea.id, []);
    expect((await load(billId)).assignments).toEqual([]);
    await restoreLineAssignments(db, billId, tea.id, before);
    expect((await load(billId)).assignments).toEqual(expect.arrayContaining(before));
  });
});

describe('tapping who had an item', () => {
  it('counts every quick tap, and Undo keeps what changed since', async () => {
    const billId = await createDraftBill(db);
    const ravi = await addPersonToBill(db, billId, 'Ravi');
    const zoya = await addPersonToBill(db, billId, 'Zoya');
    const naan = item('Naan', 1, 6000);
    await saveLines(db, billId, [naan]);
    const who = async () => (await load(billId)).assignments.map((a) => a.personId).sort();

    await Promise.all([
      toggleAssignees(db, billId, naan.id, [ravi]),
      toggleAssignees(db, billId, naan.id, [ravi]),
    ]);
    expect(await who()).toEqual([]);

    await toggleAssignees(db, billId, naan.id, [ravi]);
    const removed = await toggleAssignees(db, billId, naan.id, [ravi]);
    await toggleAssignees(db, billId, naan.id, [zoya]);
    await restoreLineAssignments(db, billId, naan.id, removed);
    expect(await who()).toEqual([ravi, zoya].sort());

    // Someone taken off the bill since stays off it.
    const both = await toggleAssignees(db, billId, naan.id, [ravi, zoya]);
    await removePersonFromBill(db, billId, ravi);
    await restoreLineAssignments(db, billId, naan.id, both);
    expect(await who()).toEqual([zoya]);
  });
});

describe('adjusting shares', () => {
  it('counts every quick tap from what is stored, within 0 and the maximum', async () => {
    const billId = await createDraftBill(db);
    const self = (await getSelf(db)).id;
    const shake = item('Oreo Shake', 3, 18000);
    await saveLines(db, billId, [shake]);
    await Promise.all([
      adjustShares(db, billId, shake.id, self, 1),
      adjustShares(db, billId, shake.id, self, 1),
    ]);
    expect((await load(billId)).assignments[0]?.shares).toBe(2);
    await adjustShares(db, billId, shake.id, self, 5, 3);
    expect((await load(billId)).assignments[0]?.shares).toBe(3);
    await adjustShares(db, billId, shake.id, self, -9);
    expect((await load(billId)).assignments).toEqual([]);
  });
});

describe('the worked example, stored and split', () => {
  it('matches the table to the paisa', async () => {
    const billId = await createDraftBill(db);
    const arjun = (await getSelf(db)).id;
    const bea = await addPersonToBill(db, billId, 'Bea');
    const chetan = await addPersonToBill(db, billId, 'Chetan');
    const paneer = item('Paneer Tikka', 1, 44000);
    const naan = item('Butter Naan', 3, 6000);
    const lassi = item('Lassi', 2, 9000);
    const dal = item('Dal Makhani', 1, 26000);
    await saveLines(db, billId, [
      paneer,
      naan,
      lassi,
      dal,
      charge('tax', 'CGST 2.5%', 2650),
      charge('tax', 'SGST 2.5%', 2650),
    ]);
    await setLineAssignees(db, billId, paneer.id, [arjun, bea]);
    await setShares(db, billId, naan.id, arjun, 2);
    await setShares(db, billId, naan.id, chetan, 1);
    await setLineAssignees(db, billId, lassi.id, [arjun, chetan]);
    await setLineAssignees(db, billId, dal.id, [arjun, bea, chetan]);

    const result = splitBill(toSplitInput(await load(billId)));
    expect(result.people.map((p) => p.totalPaise)).toEqual([54251, 32200, 24849]);
    expect(result.totalPaise).toBe(111300);
  });
});
