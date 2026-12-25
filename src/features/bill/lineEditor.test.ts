import { describe, expect, it } from 'vitest';
import type { BillLine } from '../../domain/types.ts';
import {
  blankCharge,
  blankItem,
  checkLines,
  fromBillLines,
  joinWithNext,
  lineAmount,
  linesToSave,
  markChecked,
  needsCheck,
  lineProblems,
  nextInGroup,
  sameEaters,
  scanNote,
  splitLine,
  toDraftLines,
  withUnfinished,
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

const scanned = (line: EditorLine, confidence: number): EditorLine => ({
  ...line,
  origin: { confidence, bbox: { x: 0.1, y: 0.4, w: 0.8, h: 0.02 }, source: 'ocr' },
});

describe('checking scanned lines', () => {
  it('marks doubtful scanned lines until they are checked', () => {
    const doubtful = scanned(item('Dal', 1, '280'), 0.5);
    expect(needsCheck(doubtful)).toBe(true);
    expect(needsCheck(markChecked(doubtful))).toBe(false);
    expect(needsCheck(scanned(item('Dal', 1, '280'), 0.95))).toBe(false);
    expect(needsCheck(item('Dal', 1, '280'))).toBe(false);
  });

  it('explains a line whose quantity and price don’t make its amount', () => {
    const line: BillLine = {
      id: 'a',
      billId: 'b',
      position: 0,
      kind: 'item',
      name: 'Gulab Jamun',
      qty: 24,
      unitPaise: 9000,
      amountPaise: 18000,
      confidence: 0.4,
      bbox: null,
      source: 'ocr',
    };
    expect(scanNote(line)).toBe(
      'The bill shows 24 × ₹90.00 for ₹180.00. Check the quantity and price.',
    );
    expect(scanNote({ ...line, qty: 2 })).toBeNull();
    expect(scanNote({ ...line, source: 'manual' })).toBeNull();
  });
});

describe('joining and splitting lines', () => {
  it('joins an item with the next item, adding the amounts', () => {
    const a = scanned(item('Paneer Butter', 1, '200'), 0.6);
    const tax = { ...blankCharge('tax'), price: '10' };
    const b = scanned({ ...item('Masala', 2, '40') }, 0.9);
    const joined = joinWithNext([a, tax, b], a.id);
    expect(joined.map((l) => [l.name, l.qty, l.price])).toEqual([
      ['Paneer Butter Masala', 1, '280.00'],
      ['GST', 1, '10'],
    ]);
    expect(joined[0]?.origin?.bbox).toMatchObject({ x: 0.1, y: 0.4, w: 0.8 });
    expect(joined[0]?.origin?.bbox?.h).toBeCloseTo(0.02);
    expect(needsCheck(joined[0] as EditorLine)).toBe(false);
  });

  it('makes a new line nobody has when different people had the two', () => {
    const [a, b] = [item('Dosa', 1, '300'), item('Coffee', 1, '200')];
    const had = (lineId: string, personId: string, shares = 1) => ({ lineId, personId, shares });
    expect(sameEaters([had(a.id, 'arjun'), had(b.id, 'bea')], a.id, b.id)).toBe(false);
    expect(sameEaters([had(a.id, 'bea'), had(b.id, 'bea', 2)], a.id, b.id)).toBe(false);
    expect(sameEaters([had(a.id, 'bea')], a.id, b.id)).toBe(false);
    const both = [had(a.id, 'bea'), had(a.id, 'arjun'), had(b.id, 'arjun'), had(b.id, 'bea')];
    expect(sameEaters(both, a.id, b.id)).toBe(true);
    expect(sameEaters([], a.id, b.id)).toBe(true);

    expect(joinWithNext([a, b], a.id)[0]?.id).toBe(a.id);
    const [joined] = joinWithNext([a, b], a.id, false);
    expect(joined).toMatchObject({ name: 'Dosa Coffee', price: '500.00' });
    expect([a.id, b.id]).not.toContain(joined?.id);
  });

  it('keeps a price that can’t be read, so the joined line has to be fixed', () => {
    const paneer = item('Paneer', 1, '100');
    for (const [other, price] of [
      [item('Tikka', 1, '250.505'), '100 + 250.505'],
      [item('Tikka', 2, 'abc'), '100 + 2 × abc'],
    ] as const) {
      const [joined] = joinWithNext([paneer, other], paneer.id);
      expect(joined?.price).toBe(price);
      expect(lineProblems(joined as EditorLine)).toEqual(['price']);
    }
    // A line with no price yet adds nothing, and two of them are still without a price.
    const blank = item('Paneer', 1, '');
    expect(joinWithNext([blank, item('Tikka', 1, '250')], blank.id)[0]?.price).toBe('250.00');
    expect(joinWithNext([blank, item('Tikka', 1, '')], blank.id)[0]?.price).toBe('');
  });

  it('leaves the last line of a list alone', () => {
    const a = item('Tea', 1, '20');
    expect(joinWithNext([a], a.id)).toEqual([a]);
    expect(nextInGroup([a], a.id)).toBeUndefined();
  });

  it('splits off an empty line of the same kind straight after', () => {
    const a = item('Tea Coffee', 1, '60');
    const b = item('Bun', 1, '20');
    const { lines, newId } = splitLine([a, b], a.id);
    expect(lines.map((l) => l.name)).toEqual(['Tea Coffee', '', 'Bun']);
    expect(lines[1]?.id).toBe(newId);
    const tax = { ...blankCharge('tax'), price: '10' };
    expect(splitLine([tax], tax.id).lines[1]?.kind).toBe('tax');
  });
});

describe('lines still being typed', () => {
  const typed = (name: string, price: string): EditorLine => ({ ...blankItem(), name, price });

  it('are kept apart, so the finished lines around them still save', () => {
    const lines = [typed('Dal', '260'), typed('Naan', ''), typed('Tikka', '440')];
    const { lines: saved, unfinished } = linesToSave(lines, []);
    expect(saved.map((l) => l.name)).toEqual(['Dal', 'Tikka']);
    const stored = saved.map((l, position) => ({ ...l, billId: 'b', position }));
    expect(withUnfinished(fromBillLines(stored), unfinished).map((l) => l.name)).toEqual([
      'Dal',
      'Naan',
      'Tikka',
    ]);
  });

  it('leave the last good version of a saved line in the bill', () => {
    const dal = typed('Dal', '260');
    const stored = toDraftLines([dal]).map((l) => ({ ...l, billId: 'b', position: 0 }));
    const { lines: saved, unfinished } = linesToSave([{ ...dal, price: '' }], stored);
    expect(saved.map((l) => l.amountPaise)).toEqual([26000]);
    expect(withUnfinished(fromBillLines(stored), unfinished).map((l) => l.price)).toEqual(['']);
  });
});
