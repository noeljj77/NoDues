import { describe, expect, it } from 'vitest';
import type { BillLine } from '../../domain/types.ts';
import {
  blankCharge,
  blankItem,
  checkLines,
  fromBillLines,
  lineAmount,
  toDraftLines,
  type EditorLine,
} from './lineEditor.ts';

const item = (name: string, qty: number, price: string): EditorLine => ({
  ...blankItem(),
  name,
  qty,
  price,
});

describe('lineAmount', () => {
  it('multiplies an item price by its quantity', () => {
    expect(lineAmount(item('Butter Naan', 3, '60'))).toBe(18000);
  });

  it('makes a discount negative and a round-off follow its sign', () => {
    expect(lineAmount({ ...blankCharge('discount'), price: '120' })).toBe(-12000);
    expect(lineAmount({ ...blankCharge('roundoff'), price: '0.25' })).toBe(25);
    expect(lineAmount({ ...blankCharge('roundoff'), price: '0.25', negative: true })).toBe(-25);
  });

  it('is null while the price is not a valid amount', () => {
    expect(lineAmount(item('Tea', 1, '12.345'))).toBeNull();
    expect(lineAmount(item('Tea', 1, ''))).toBeNull();
  });
});

describe('checkLines', () => {
  it('adds up a valid bill', () => {
    const check = checkLines([
      item('Paneer Tikka', 1, '440'),
      item('Butter Naan', 3, '60'),
      { ...blankCharge('tax'), name: 'CGST', price: '26.50' },
      blankItem(),
    ]);
    expect(check).toEqual({ ok: true, totalPaise: 64650, itemCount: 2, message: null });
  });

  it.each<[string, EditorLine[], string]>([
    ['no items', [blankItem(), { ...blankCharge('tax'), price: '5' }], 'Add at least one item.'],
    ['an unnamed item', [item('', 1, '50')], 'Give every item a name.'],
    ['a bad price', [item('Tea', 1, '1.234')], 'Check the prices marked in red.'],
    ['a missing price', [item('Tea', 1, '')], 'Check the prices marked in red.'],
    [
      'a discount bigger than the bill',
      [item('Tea', 1, '20'), { ...blankCharge('discount'), price: '25' }],
      'The discount is bigger than the bill.',
    ],
  ])('stops on %s', (_label, lines, message) => {
    expect(checkLines(lines)).toMatchObject({ ok: false, message });
  });
});

describe('saving and loading', () => {
  it('turns editor rows into bill lines and back', () => {
    const rows: EditorLine[] = [
      item(' Butter   Naan ', 3, '60'),
      blankItem(),
      { ...blankCharge('discount'), price: '50' },
      { ...blankCharge('roundoff'), price: '0.40', negative: true },
    ];
    const lines = toDraftLines(rows);
    expect(lines.map((l) => [l.kind, l.name, l.qty, l.unitPaise, l.amountPaise])).toEqual([
      ['item', 'Butter Naan', 3, 6000, 18000],
      ['discount', 'Discount', 1, null, -5000],
      ['roundoff', 'Round-off', 1, null, -40],
    ]);
    expect(lines[0]).toMatchObject({ source: 'manual', confidence: 1, bbox: null });

    const back = fromBillLines(lines.map((l, position) => ({ ...l, billId: 'b', position })));
    expect(back.map((l) => [l.kind, l.name, l.qty, l.price, l.negative])).toEqual([
      ['item', 'Butter Naan', 3, '60.00', false],
      ['discount', 'Discount', 1, '50.00', true],
      ['roundoff', 'Round-off', 1, '0.40', true],
    ]);
  });

  it('edits a scanned line with an uneven unit price as one line of the whole amount', () => {
    const scanned: BillLine = {
      id: 'x',
      billId: 'b',
      position: 0,
      kind: 'item',
      name: 'Roti',
      qty: 3,
      unitPaise: null,
      amountPaise: 10000,
      confidence: 0.8,
      bbox: { x: 0, y: 0, w: 1, h: 0.1 },
      source: 'ocr',
    };
    const [row] = fromBillLines([scanned]);
    expect(row).toMatchObject({ qty: 1, price: '100.00' });
    expect(toDraftLines(row ? [row] : [])[0]).toMatchObject({
      amountPaise: 10000,
      source: 'ocr',
      confidence: 0.8,
    });
  });
});
