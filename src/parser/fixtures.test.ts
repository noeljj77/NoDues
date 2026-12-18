import { describe, expect, it } from 'vitest';
import type { LineKind, Paise } from '../domain/types.ts';
import type { OcrResult } from '../ocr/types.ts';
import { parseBill } from './parseBill.ts';
import { checkTotal } from './total.ts';

interface ExpectedLine {
  kind: LineKind;
  name: string;
  qty: number;
  unitPaise: Paise | null;
  amountPaise: Paise;
}
interface Expected {
  restaurant: string;
  printedTotalPaise: Paise;
  lines: ExpectedLine[];
}

const ocr = import.meta.glob<OcrResult>('../../tests/fixtures/bills/*.ocr.json', {
  eager: true,
  import: 'default',
});
const backup = import.meta.glob<OcrResult>('../../tests/fixtures/bills/*.tesseract.json', {
  eager: true,
  import: 'default',
});
const expected = import.meta.glob<Expected>('../../tests/fixtures/bills/*.expected.json', {
  eager: true,
  import: 'default',
});
const bills = Object.keys(expected).map((path) => ({
  name: /([^/]+)\.expected\.json$/.exec(path)?.[1] ?? path,
  expected: expected[path] as Expected,
  ocr: ocr[path.replace('.expected.json', '.ocr.json')] as OcrResult,
  backup: backup[path.replace('.expected.json', '.tesseract.json')],
}));

const sameName = (a: string, b: string) =>
  a.toLowerCase().replace(/\s+/g, ' ') === b.toLowerCase().replace(/\s+/g, ' ');
const sameLine = (a: ExpectedLine, b: ExpectedLine) =>
  a.kind === b.kind &&
  sameName(a.name, b.name) &&
  a.qty === b.qty &&
  a.unitPaise === b.unitPaise &&
  a.amountPaise === b.amountPaise;

describe('parsing the test bills', () => {
  it('has at least 15 bills, each read by the bill reader', () => {
    expect(bills.length).toBeGreaterThanOrEqual(15);
    for (const bill of bills) expect(bill.ocr, bill.name).toBeDefined();
  });

  /** The share of expected item lines the parser got exactly right, and the ones it missed. */
  function itemAccuracy(read: (bill: (typeof bills)[number]) => OcrResult | undefined) {
    let items = 0;
    let right = 0;
    const misses: string[] = [];
    for (const bill of bills) {
      const result = read(bill);
      if (!result) continue;
      const parsed = parseBill(result.lines).lines.filter((line) => line.kind === 'item');
      for (const line of bill.expected.lines.filter((l) => l.kind === 'item')) {
        items += 1;
        if (parsed.some((p) => sameLine(p, line))) right += 1;
        else misses.push(`${bill.name}: ${line.name}`);
      }
    }
    return { share: right / items, items, misses };
  }

  it('gets at least 85% of item lines right with no edits', () => {
    const { share, misses } = itemAccuracy((bill) => bill.ocr);
    if (misses.length > 0) console.log(`Item lines missed:\n  ${misses.join('\n  ')}`);
    expect(share).toBeGreaterThanOrEqual(0.85);
  });

  it('still gets most item lines right from the backup reader', () => {
    const { share, items, misses } = itemAccuracy((bill) => bill.backup);
    console.log(
      `Backup reader: ${String(Math.round(share * 100))}% of ${String(items)} item lines right.` +
        (misses.length > 0 ? ` Missed:\n  ${misses.join('\n  ')}` : ''),
    );
    expect(items).toBeGreaterThan(0);
    expect(share).toBeGreaterThanOrEqual(0.8);
  });

  it.each(bills.map((bill) => [bill.name, bill] as const))('reads %s', (_name, bill) => {
    const parsed = parseBill(bill.ocr.lines);
    expect.soft(parsed.restaurant?.toLowerCase()).toBe(bill.expected.restaurant.toLowerCase());
    expect.soft(parsed.printedTotalPaise).toBe(bill.expected.printedTotalPaise);
    const simple = parsed.lines.map(({ kind, name, qty, unitPaise, amountPaise }) => ({
      kind,
      name: name.toLowerCase(),
      qty,
      unitPaise,
      amountPaise,
    }));
    expect
      .soft(simple)
      .toEqual(bill.expected.lines.map((line) => ({ ...line, name: line.name.toLowerCase() })));
  });

  it('shows the gap whenever the lines miss the printed total', () => {
    for (const bill of bills) {
      for (const result of [bill.ocr, bill.backup]) {
        if (!result) continue;
        const parsed = parseBill(result.lines);
        const amounts = parsed.lines.map((line) => line.amountPaise);
        const sum = amounts.reduce((a, b) => a + b, 0);
        const check = checkTotal(amounts, parsed.printedTotalPaise);
        if (parsed.printedTotalPaise === null) expect(check.status).toBe('unknown');
        else if (sum === parsed.printedTotalPaise) expect(check.status).toBe('match');
        else expect(check).toMatchObject({ gapPaise: Math.abs(parsed.printedTotalPaise - sum) });
      }
    }
  });
});
