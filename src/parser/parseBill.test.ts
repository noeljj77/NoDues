import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { foreignCurrency } from './currency.ts';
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
      billedOn: null,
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

describe('awkward bills', () => {
  const bill = (...lines: string[]) => parseBill(read(['Spice Hut', ...lines].join('\n')));
  const columns = 'Item Qty Rate Amount';
  const dal = 'Dal 1 260.00 260.00';
  const brief = (parsed: ReturnType<typeof parseBill>) =>
    parsed.lines.map((l) => [l.kind, l.name, l.qty, l.amountPaise]);

  it.each([
    'RO Water',
    'Welcome Drink',
    'Bone Less Chicken',
    'Vat 69 Whisky',
    'Date Shake',
    'Less Sugar Tea',
    'Container Biryani',
    'Card Board Pizza',
    'Cover Charge Mocktail',
    'Service Dosa',
    'Tip Top Ice Cream',
    'Special Offer Thali',
    'Order Of Fries',
    'Cash Nut Curry',
    'Mobile Momos',
  ])('reads %s as a dish', (dish) => {
    for (const first of [`${dish} 2 100.00 200.00`, `${dish} 2.00 100.00 200.00`]) {
      const parsed = bill(columns, first, dal, 'Naan 3 60.00 180.00', 'Grand Total 640.00');
      expect(brief(parsed)).toEqual([
        ['item', dish, 2, 20000],
        ['item', 'Dal', 1, 26000],
        ['item', 'Naan', 3, 18000],
      ]);
      expect(parsed.printedTotalPaise).toBe(64000);
    }
  });

  it('reads common keyword dishes with only an amount', () => {
    const parsed = bill(dal, 'RO Water 20.00', 'Welcome Drink 120.00', 'Boneless Tikka 300.00');
    expect(parsed.lines.map((l) => l.kind)).toEqual(['item', 'item', 'item', 'item']);
  });

  it('still reads real charges as charges', () => {
    const parsed = bill(
      dal,
      'Packing Charges 2 10.00 20.00',
      'VAT 20% on Liquor 40.00',
      'Less Discount 10.00',
      'R/O -0.50',
      'Total 309.50',
    );
    expect(parsed.lines.map((l) => l.kind)).toEqual([
      'item',
      'other',
      'tax',
      'discount',
      'roundoff',
    ]);
  });

  it('does not count a tax summary below the total twice', () => {
    const parsed = bill(
      dal,
      'CGST 2.5% 6.50',
      'SGST 2.5% 6.50',
      'Grand Total 273.00',
      'CGST 2.5% 260.00 6.50',
      'SGST 2.5% 260.00 6.50',
    );
    expect(parsed.lines).toHaveLength(3);
    expect(parsed.printedTotalPaise).toBe(27300);
  });

  it('keeps charges between a total and the grand total', () => {
    const parsed = bill(dal, 'GST 13.00', 'Total 273.00', 'Tip 20.00', 'Grand Total 293.00');
    expect(parsed.lines.map((l) => l.kind)).toEqual(['item', 'tax', 'other']);
    expect(parsed).toMatchObject({ printedSubtotalPaise: 27300, printedTotalPaise: 29300 });
  });

  it.each(['Grand Total 700', 'Grand Total Rs. 700', 'Net Amount 700/-', 'Total ₹700'])(
    'reads the whole-rupee total in "%s"',
    (total) => {
      const parsed = bill('Dal 2 220.00 440.00', dal, total);
      expect(parsed.printedTotalPaise).toBe(70000);
    },
  );

  it('does not take a count of items for the total', () => {
    expect(bill('Dal 2 220.00 440.00', dal, 'Total 3').printedTotalPaise).toBeNull();
  });

  it('reads quantities printed with decimals', () => {
    expect(brief(bill('Tikka 2.00 440.00', 'Coke 1.00 90.00', 'Naan 3.000 60.00 180.00'))).toEqual([
      ['item', 'Tikka', 2, 44000],
      ['item', 'Coke', 1, 9000],
      ['item', 'Naan', 3, 18000],
    ]);
  });

  it('reads a rate printed before the quantity', () => {
    const want = [
      ['item', 'Tikka', 2, 44000],
      ['item', 'Roti', 20, 20000],
    ];
    expect(brief(bill('Tikka 220.00 2 440.00', 'Roti 10.00 20 200.00'))).toEqual(want);
    expect(brief(bill('Item Rate Qty Amount', 'Tikka 220 2 440', 'Roti 10 20 200'))).toEqual(want);
  });

  it('leaves serial numbers out of names', () => {
    const names = (parsed: ReturnType<typeof parseBill>) => parsed.lines.map((l) => l.name);
    expect(
      names(bill('Sl Item Qty Rate Amount', '1 Tikka 2 220.00 440.00', '2 Naan 3 60.00 180.00')),
    ).toEqual(['Tikka', 'Naan']);
    expect(names(bill('1. Tikka 2 220.00 440.00', '2. Naan 3 60.00 180.00'))).toEqual([
      'Tikka',
      'Naan',
    ]);
  });

  it('reads the printed date, day first', () => {
    expect(bill('Date: 05/12/2026 20:14', dal).billedOn).toBe('2026-12-05');
    expect(bill('5 Dec 26 8:14 pm', dal).billedOn).toBe('2026-12-05');
    expect(bill('Date: 31/02/2026', dal).billedOn).toBeNull();
    expect(bill(dal).billedOn).toBeNull();
  });
});

describe('a supermarket receipt from the UAE', () => {
  // Laid out like a real one, with the store, numbers and prices made up.
  const receipt = `
    Sunmart m 39 ,L
    Al Example Street
    TRN:100000000000003
    FOR INQUIRIES CALL 800 1 23 45
    TAX INVOICE
    330
    1× COLD COFFEE CAN 6.25 T
    2x WATER 500ML 3.00 T
    AED# TOT 9.25
    CARD NO: 400000******0000
    AUTH:123456 12345678 100000012345
    AED EFT Credit Card 9.25
    AED CHANGE 00
    VAT% AMOUNT(eXCI VAT) VAT AMOUNT
    5% 8.81 44
    TOTAL ITEMS 3
    10:15 0882 04 0145 104
    DATE05/11/26`;

  it('finds only the items, the total and the date', () => {
    const bill = parseBill(read(receipt, 0.75));
    expect(bill.restaurant).toBe('Sunmart');
    expect(bill.lines).toEqual([
      expect.objectContaining({ kind: 'item', name: 'Cold Coffee Can', qty: 1, amountPaise: 625 }),
      expect.objectContaining({ kind: 'item', name: 'Water 500ml', qty: 2, amountPaise: 300 }),
    ]);
    expect(bill.printedTotalPaise).toBe(925);
    expect(bill.billedOn).toBe('2026-11-05');
    expect(foreignCurrency(read(receipt))).toBe('AED');
  });

  it('doesn’t add VAT that the prices already include', () => {
    const bill = parseBill(read('Coffee AED 10.00\nCake AED 11.00\nTotal AED 21.00\nVAT 5% 1.00'));
    expect(bill.lines.map((l) => l.amountPaise)).toEqual([1000, 1100]);
    expect(bill.printedTotalPaise).toBe(2100);
  });

  it('treats a bill as rupees unless it clearly says otherwise', () => {
    expect(foreignCurrency(read('Dosa 120.00\nTotal 120.00'))).toBeNull();
    expect(foreignCurrency(read('Dosa AED 120.00\nTotal 120.00'))).toBeNull();
    expect(foreignCurrency(read('GSTIN 29ABC\nDosa $120\nTotal $120'))).toBeNull();
    expect(foreignCurrency(read('Bagel $4.00\nTotal $4.00'))).toBe('USD');
    expect(items('Bagel $4.00\nTotal $4.00')).toEqual([
      expect.objectContaining({ name: 'Bagel', amountPaise: 400 }),
    ]);
  });
});
