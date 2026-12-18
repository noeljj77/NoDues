import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseBill } from './parseBill.ts';
import type { ReadLine } from './types.ts';

/** Lines as the reader would give them, all read with the given confidence. */
const read = (text: string, confidence = 0.99): ReadLine[] =>
  text
    .trim()
    .split('\n')
    .map((line, i) => ({
      text: line.trim(),
      confidence,
      bbox: { x: 0.1, y: i / 40, w: 0.8, h: 0.02 },
    }));

const items = (text: string) => parseBill(read(text)).lines.filter((line) => line.kind === 'item');

describe('parseBill', () => {
  it('reads name, quantity, rate and amount', () => {
    expect(items('Paneer Tikka 2 220.00 440.00')).toEqual([
      expect.objectContaining({
        name: 'Paneer Tikka',
        qty: 2,
        unitPaise: 22000,
        amountPaise: 44000,
        flags: [],
      }),
    ]);
  });

  it('takes a missing quantity as 1, or from amount ÷ rate', () => {
    expect(items('Veg Puff 45.00')[0]).toMatchObject({
      qty: 1,
      unitPaise: 4500,
      amountPaise: 4500,
    });
    expect(items('Chilli Chicken 160.00 320.00')[0]).toMatchObject({
      qty: 2,
      unitPaise: 16000,
      amountPaise: 32000,
    });
  });

  it('works out a missing rate as amount ÷ quantity', () => {
    expect(items('Idli Vada 2 140.00')[0]).toMatchObject({
      qty: 2,
      unitPaise: 7000,
      amountPaise: 14000,
    });
  });

  it('reads a quantity before the name, and "qty x rate"', () => {
    expect(items('4 Aloo Paratha 280\n2 Chai 40')[0]).toMatchObject({
      name: 'Aloo Paratha',
      qty: 4,
      unitPaise: 7000,
    });
    expect(items('Rose Milk 2 x 50.00 100.00')[0]).toMatchObject({
      name: 'Rose Milk',
      qty: 2,
      unitPaise: 5000,
    });
  });

  it('joins an item whose numbers are on the next line', () => {
    expect(items('Full Meals\n3 x 150.00 450.00\nCurd Rice\n1 x 80.00 80.00')).toEqual([
      expect.objectContaining({ name: 'Full Meals', qty: 3, unitPaise: 15000, amountPaise: 45000 }),
      expect.objectContaining({ name: 'Curd Rice', qty: 1, unitPaise: 8000, amountPaise: 8000 }),
    ]);
  });

  it('keeps numbers that are part of the name', () => {
    expect(items('Chicken 65 1 220.00 220.00\nCoke 500ml 3 60.00 180.00')).toEqual([
      expect.objectContaining({ name: 'Chicken 65', qty: 1, amountPaise: 22000 }),
      expect.objectContaining({ name: 'Coke 500ml', qty: 3, amountPaise: 18000 }),
    ]);
  });

  it('flags a line whose numbers disagree instead of guessing', () => {
    const [line] = items('Gulab Jamun 24 90.00 180.00');
    expect(line).toMatchObject({ qty: 24, unitPaise: 9000, amountPaise: 18000 });
    expect(line?.flags).toContain('math');
    expect(line?.confidence).toBeLessThan(0.8);
  });

  it('fixes letters read as digits, and marks the number to check', () => {
    const [line] = items('Masala Dosa 1 9O.00 9O.00');
    expect(line).toMatchObject({ unitPaise: 9000, amountPaise: 9000 });
    expect(line?.flags).toContain('number');
    expect(line?.confidence).toBeLessThan(0.8);
  });

  it('reads a comma as a decimal point', () => {
    expect(parseBill(read('Dosa 1 120,00 120,00\nTotal 120,00')).printedTotalPaise).toBe(12000);
  });

  it('carries the reader’s doubt through to the line', () => {
    const [line] = parseBill(read('Paneer Tikka 2 220.00 440.00', 0.55)).lines;
    expect(line?.confidence).toBe(0.55);
    expect(line?.flags).toEqual(['number', 'text']);
  });

  it('drops an unreadable scrap where the quantity goes', () => {
    const lines: ReadLine[] = [
      {
        text: 'Dal Makhani uh 280.00 280.00',
        confidence: 0.37,
        bbox: null,
        words: [
          { text: 'Dal', confidence: 0.95 },
          { text: 'Makhani', confidence: 0.95 },
          { text: 'uh', confidence: 0.37 },
          { text: '280.00', confidence: 0.9 },
          { text: '280.00', confidence: 0.9 },
        ],
      },
    ];
    const [line] = parseBill(lines).lines;
    expect(line).toMatchObject({ name: 'Dal Makhani', qty: 1, amountPaise: 28000 });
    expect(line?.flags).toContain('number');
  });

  it('sorts charges by kind and keeps their signs', () => {
    const bill = parseBill(
      read(`
        Pizza 1 500.00 500.00
        Sub Total 500.00
        Discount 10% 50.00
        S.C. 5% 22.50
        CGST 2.5% 11.81
        SGST 2.5% 11.81
        Packing Charges 20.00
        R/O -0.12
        Grand Total 516.00
      `),
    );
    expect(bill.lines.map((line) => [line.kind, line.name, line.amountPaise])).toEqual([
      ['item', 'Pizza', 50000],
      ['discount', 'Discount 10%', -5000],
      ['service', 'S.C. 5%', 2250],
      ['tax', 'CGST 2.5%', 1181],
      ['tax', 'SGST 2.5%', 1181],
      ['other', 'Packing Charges', 2000],
      ['roundoff', 'R/O', -12],
    ]);
    expect(bill.printedSubtotalPaise).toBe(50000);
    expect(bill.printedTotalPaise).toBe(51600);
  });

  it('leaves out the header and footer, and finds the restaurant', () => {
    const bill = parseBill(
      read(`
        HOTEL ANNAPURNA
        MG Road, Bengaluru 560001
        GSTIN: 29ABCDE1234F1Z5
        Bill No: 4521   Table: 7
        Date: 18/12/2026  Time: 20:41
        Item Qty Rate Amount
        Dosa 2 60.00 120.00
        Total 120.00
        Total Qty: 2
        Cash 200.00
        Change 80.00
        Thank you! Visit again
      `),
    );
    expect(bill.restaurant).toBe('Hotel Annapurna');
    expect(bill.lines).toHaveLength(1);
    expect(bill.printedTotalPaise).toBe(12000);
  });

  it('treats a total followed by more charges as a subtotal', () => {
    const bill = parseBill(
      read('Dosa 1 100.00 100.00\nTotal 100.00\nGST 5% 5.00\nNet Amount 105.00'),
    );
    expect(bill.printedSubtotalPaise).toBe(10000);
    expect(bill.printedTotalPaise).toBe(10500);
    expect(bill.lines.map((line) => line.kind)).toEqual(['item', 'tax']);
  });

  it('reads items in whole rupees when only the taxes have paise', () => {
    const bill = parseBill(
      read(`
        CHAI STOP
        HSR Layout Sector 2
        Lassi 3 180
        Chai 4 80
        CGST 2.5% 6.50
        SGST 2.5% 6.50
        Total 273.00
      `),
    );
    expect(bill.lines.map((l) => [l.kind, l.name, l.qty, l.amountPaise])).toEqual([
      ['item', 'Lassi', 3, 18000],
      ['item', 'Chai', 4, 8000],
      ['tax', 'CGST 2.5%', 1, 650],
      ['tax', 'SGST 2.5%', 1, 650],
    ]);
    expect(bill.printedTotalPaise).toBe(27300);
  });

  it('turns an all-capitals dish into title case', () => {
    expect(items('PANEER BUTTER MASALA 1 280.00 280.00')[0]?.name).toBe('Paneer Butter Masala');
  });

  it('keeps an item with no readable name, marked to fix', () => {
    const [line] = parseBill(read('Dosa 1 100.00 100.00\n2 50.00 100.00')).lines.slice(1);
    expect(line).toMatchObject({ name: '', qty: 2, amountPaise: 10000 });
    expect(line?.flags).toContain('name');
  });

  it('returns nothing for a photo with no text', () => {
    expect(parseBill([])).toEqual({
      restaurant: null,
      lines: [],
      printedSubtotalPaise: null,
      printedTotalPaise: null,
    });
  });

  it('never throws, and items always have a sensible quantity', () => {
    void fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 40 }), { maxLength: 30 }), (texts) => {
        const bill = parseBill(texts.map((text) => ({ text, confidence: 0.9, bbox: null })));
        for (const line of bill.lines) {
          expect(Number.isSafeInteger(line.amountPaise)).toBe(true);
          expect(line.qty).toBeGreaterThanOrEqual(1);
          expect(line.confidence).toBeGreaterThanOrEqual(0);
          expect(line.confidence).toBeLessThanOrEqual(1);
        }
      }),
    );
  });
});
