import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_OWNER_ID, NoDuesDB, type BillRecord } from './schema.ts';
import type { BillLine } from '../domain/types.ts';
import { newId } from '../lib/ids.ts';

let db: NoDuesDB;

beforeEach(async () => {
  db = new NoDuesDB(`test-${newId()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function bill(overrides: Partial<BillRecord> = {}): BillRecord {
  const now = new Date('2026-12-18T20:00:00.000Z').toISOString();
  return {
    id: newId(),
    ownerId: LOCAL_OWNER_ID,
    title: 'Dinner',
    restaurant: 'Barbeque Nation',
    billedAt: now,
    payerPersonId: newId(),
    printedTotalPaise: 111300,
    status: 'draft',
    photoId: null,
    ocrEngine: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function line(billId: string, position: number, name: string, amountPaise: number): BillLine {
  return {
    id: newId(),
    billId,
    position,
    kind: 'item',
    name,
    qty: 1,
    unitPaise: amountPaise,
    amountPaise,
    confidence: 1,
    bbox: null,
    source: 'manual',
  };
}

describe('database schema', () => {
  it('creates every table', () => {
    expect(db.tables.map((t) => t.name).sort()).toEqual([
      'assignments',
      'billLines',
      'billPeople',
      'bills',
      'outbox',
      'people',
      'photos',
      'settings',
    ]);
  });

  it('stores money as integer paise exactly', async () => {
    const b = bill({ printedTotalPaise: 24550 });
    await db.bills.add(b);
    const saved = await db.bills.get(b.id);
    expect(saved?.printedTotalPaise).toBe(24550);
    expect(Number.isSafeInteger(saved?.printedTotalPaise)).toBe(true);
  });

  it('returns a bill’s lines in bill order', async () => {
    const b = bill();
    await db.bills.add(b);
    await db.billLines.bulkAdd([
      line(b.id, 2, 'Lassi', 18000),
      line(b.id, 0, 'Paneer Tikka', 44000),
      line(b.id, 1, 'Butter Naan', 18000),
      line(newId(), 0, 'Another bill’s line', 100),
    ]);
    const lines = await db.billLines
      .where('[billId+position]')
      .between([b.id, Number.MIN_SAFE_INTEGER], [b.id, Number.MAX_SAFE_INTEGER])
      .toArray();
    expect(lines.map((l) => l.name)).toEqual(['Paneer Tikka', 'Butter Naan', 'Lassi']);
  });

  it('keeps one assignment per line and person', async () => {
    const billId = newId();
    const lineId = newId();
    const personId = newId();
    await db.assignments.put({ billId, lineId, personId, shares: 1 });
    await db.assignments.put({ billId, lineId, personId, shares: 2 });
    const all = await db.assignments.where('billId').equals(billId).toArray();
    expect(all).toEqual([{ billId, lineId, personId, shares: 2 }]);
  });

  it('lists a bill’s people in the order they were added', async () => {
    const billId = newId();
    const [arjun, bea, chetan] = [newId(), newId(), newId()];
    await db.billPeople.bulkAdd([
      { billId, personId: chetan, position: 2, paidAt: null },
      { billId, personId: arjun, position: 0, paidAt: null },
      { billId, personId: bea, position: 1, paidAt: '2026-12-18T21:00:00.000Z' },
    ]);
    const people = await db.billPeople
      .where('[billId+position]')
      .between([billId, Number.MIN_SAFE_INTEGER], [billId, Number.MAX_SAFE_INTEGER])
      .toArray();
    expect(people.map((p) => p.personId)).toEqual([arjun, bea, chetan]);
  });

  it('keeps settings by key', async () => {
    await db.settings.put({ key: 'payerUpiId', value: 'arjun@okicici' });
    expect((await db.settings.get('payerUpiId'))?.value).toBe('arjun@okicici');
  });
});
