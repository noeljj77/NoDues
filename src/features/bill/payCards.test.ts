import { describe, expect, it } from 'vitest';
import type { BillPerson, LoadedBill } from '../../db/bills.ts';
import type { BillLineRecord } from '../../db/schema.ts';
import { buildPayCards } from './payCards.ts';

function person(id: string, name: string, position: number, extra: Partial<BillPerson> = {}) {
  return {
    id,
    ownerId: 'local',
    name,
    upiId: null,
    isSelf: false,
    lastUsedAt: null,
    position,
    paidAt: null,
    ...extra,
  } satisfies BillPerson;
}

function line(id: string, kind: BillLineRecord['kind'], name: string, qty: number, amount: number) {
  return {
    id,
    billId: 'bill',
    position: 0,
    kind,
    name,
    qty,
    unitPaise: kind === 'item' ? amount / qty : null,
    amountPaise: amount,
    confidence: 1,
    bbox: null,
    source: 'manual',
  } satisfies BillLineRecord;
}

/** A 6-item bill for 4 people: Noel paid; Asha, Ravi and Zoya pay him back. */
function sixItemBill(upiId: string | null = 'noel@okaxis'): LoadedBill {
  const share = (lineId: string, personId: string, shares = 1) => ({
    billId: 'bill',
    lineId,
    personId,
    shares,
  });
  return {
    bill: {
      id: 'bill',
      ownerId: 'local',
      title: 'Truffles',
      restaurant: 'Truffles',
      billedAt: new Date(2026, 11, 18, 21).toISOString(),
      payerPersonId: 'noel',
      printedTotalPaise: null,
      status: 'sent',
      photoId: null,
      ocrEngine: null,
      createdAt: '',
      updatedAt: '',
    },
    people: [
      person('noel', 'Noel', 0, { isSelf: true, upiId }),
      person('asha', 'Asha', 1),
      person('ravi', 'Ravi', 2),
      person('zoya', 'Zoya', 3),
    ],
    lines: [
      line('burger', 'item', 'Classic Burger', 1, 32000),
      line('fries', 'item', 'Peri Peri Fries', 2, 36000),
      line('shake', 'item', 'Oreo Shake', 3, 54000),
      line('pasta', 'item', 'Alfredo Pasta', 1, 41000),
      line('salad', 'item', 'Caesar Salad', 1, 27500),
      line('brownie', 'item', 'Brownie Sundae', 1, 22000),
      line('cgst', 'tax', 'CGST 2.5%', 1, 5313),
      line('sgst', 'tax', 'SGST 2.5%', 1, 5313),
      line('sc', 'service', 'Service charge', 1, 10625),
      line('ro', 'roundoff', 'Round off', 1, -51),
    ],
    assignments: [
      share('burger', 'noel'),
      share('fries', 'noel'),
      share('fries', 'ravi'),
      share('shake', 'asha', 2),
      share('shake', 'zoya', 1),
      share('pasta', 'ravi'),
      share('salad', 'zoya'),
      share('brownie', 'noel'),
      share('brownie', 'asha'),
      share('brownie', 'ravi'),
      share('brownie', 'zoya'),
    ],
  };
}

describe('buildPayCards: a 6-item bill for 4 people', () => {
  const result = buildPayCards(sixItemBill());
  if (!result.ok) throw new Error('the bill does not split');
  const byName = Object.fromEntries(result.cards.map((c) => [c.person.name, c]));

  it('gives everyone the right amount, adding up to the bill', () => {
    // Items: Noel 320 + 180 + 55 = 555; Asha 360 + 55 = 415; Ravi 180 + 410 + 55 = 645;
    // Zoya 180 + 275 + 55 = 510. Subtotal ₹2,125.00; charges ₹212.00 spread 555:415:645:510.
    expect(
      result.cards.map((c) => [c.person.name, c.split.itemsPaise, c.split.chargesPaise]),
    ).toEqual([
      ['Ravi', 64500, 6435],
      ['Noel', 55500, 5537],
      ['Zoya', 51000, 5088],
      ['Asha', 41500, 4140],
    ]);
    expect(result.totalPaise).toBe(233700);
    expect(result.cards.reduce((s, c) => s + c.split.totalPaise, 0)).toBe(233700);
  });

  it('sorts cards by amount, highest first', () => {
    const totals = result.cards.map((c) => c.split.totalPaise);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
  });

  it('gives the payer a card with no request', () => {
    expect(byName.Noel).toMatchObject({ isPayer: true, upiUri: null, shareText: null });
  });

  it('builds a UPI link to the payer for the exact amount', () => {
    expect(byName.Ravi?.upiUri).toBe(
      'upi://pay?pa=noel@okaxis&pn=Noel&am=709.35&cu=INR&tn=NoDues%3A%20Truffles%2018%20Dec',
    );
    expect(byName.Asha?.upiUri).toContain('&am=456.40&');
  });

  it('writes a WhatsApp message with the friend’s items and amount', () => {
    expect(byName.Asha?.shareText).toBe(
      [
        'Hi Asha, here’s your share of the bill at Truffles on 18 Dec. Noel paid.',
        '',
        '• Oreo Shake (2/3): ₹360.00',
        '• Brownie Sundae (1/4): ₹55.00',
        '• Tax and charges: ₹41.40',
        '',
        'Your share: ₹456.40',
        'Pay Noel on UPI: noel@okaxis',
      ].join('\n'),
    );
  });
});

describe('buildPayCards: problems', () => {
  it('builds no requests until the payer has a valid UPI ID', () => {
    for (const upiId of [null, 'noel']) {
      const result = buildPayCards(sixItemBill(upiId));
      expect(result.ok && result.payerUpiId).toBe(null);
      expect(result.ok && result.cards.every((c) => c.upiUri === null)).toBe(true);
    }
  });

  it('builds no cards while a price is being retyped, so an old amount is never asked for', () => {
    const bill = sixItemBill();
    const line = { id: 'salad', kind: 'item' as const, name: 'Salad', qty: 1, negative: false };
    bill.unfinished = [{ index: 4, line: { ...line, price: '' } }];
    expect(buildPayCards(bill)).toEqual({ ok: false, unfinished: true });
  });

  it('reports unassigned items instead of amounts', () => {
    const bill = sixItemBill();
    bill.assignments = bill.assignments.filter((a) => a.lineId !== 'salad');
    const result = buildPayCards(bill);
    expect(result.ok).toBe(false);
    if (result.ok || result.unfinished) throw new Error('expected a split problem');
    expect(result.error.code).toBe('unassigned_items');
    expect(result.error.lineIds).toEqual(['salad']);
  });
});
