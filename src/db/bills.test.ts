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
  saveBillDetails,
  saveLines,
  savedFriends,
  setBillStatus,
  setLineAssignees,
  setShares,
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

  it('keep a scanned bill even when nothing was found on it', async () => {
    const scanned = await createScannedBill(
      db,
      { blob: new Blob(['jpeg']), width: 1200, height: 1600 },
      { engine: 'paddle', lines: [], angle: -4, width: 1200, height: 1600, ms: 2100 },
      { restaurant: null, lines: [], printedSubtotalPaise: null, printedTotalPaise: null },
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

  it('save what was read off a scanned bill as its lines', async () => {
    const box = { x: 0.1, y: 0.3, w: 0.8, h: 0.02 };
    const scanned = await createScannedBill(
      db,
      { blob: new Blob(['jpeg']), width: 1200, height: 1600 },
      { engine: 'paddle', lines: [], angle: 0, width: 1200, height: 1600, ms: 2100 },
      {
        restaurant: 'Hotel Annapurna',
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
    const keep = await createDraftBill(db);

    expect((await listOpenBills(db)).map((s) => s.bill.id).sort()).toEqual(
      [typed, withFriend].sort(),
    );
    expect(await purgeEmptyDrafts(db, keep)).toBe(1);
    expect(await loadBill(db, empty)).toBeUndefined();
    expect(await loadBill(db, keep)).toBeDefined();
    expect(await loadBill(db, typed)).toBeDefined();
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
  async function billForTwo() {
    const billId = await createDraftBill(db);
    const asha = await addPersonToBill(db, billId, 'Asha');
    const ravi = await addPersonToBill(db, billId, 'Ravi');
    await addPersonToBill(db, billId, 'Zoya');
    await setBillStatus(db, billId, 'sent');
    return { billId, asha, ravi };
  }

  it('settles the bill once everyone who owes has paid, and reopens it if unticked', async () => {
    const { billId, asha, ravi } = await billForTwo();
    // Zoya owes nothing, so she isn't waited for.
    const owing = [asha, ravi];

    expect(await setPersonPaid(db, billId, asha, true, owing)).toBe('sent');
    expect((await load(billId)).people.find((p) => p.id === asha)?.paidAt).toEqual(
      expect.any(String),
    );
    expect(await setPersonPaid(db, billId, ravi, true, owing)).toBe('settled');
    expect((await listOpenBills(db)).map((s) => s.bill.id)).toEqual([]);
    expect((await listSettledBills(db)).map((s) => s.bill.id)).toEqual([billId]);

    expect(await setPersonPaid(db, billId, ravi, false, owing)).toBe('sent');
    expect((await load(billId)).people.find((p) => p.id === ravi)?.paidAt).toBeNull();
    expect(await listSettledBills(db)).toEqual([]);
  });

  it('lists settled bills newest meal first, with the friends on each', async () => {
    const older = await createDraftBill(db, new Date('2026-11-02T20:00:00'));
    const newer = await createDraftBill(db, new Date('2026-12-10T20:00:00'));
    const bea = await addPersonToBill(db, older, 'Bea');
    const chetan = await addPersonToBill(db, newer, 'Chetan');
    await setPersonPaid(db, older, bea, true, [bea]);
    await setPersonPaid(db, newer, chetan, true, [chetan]);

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
