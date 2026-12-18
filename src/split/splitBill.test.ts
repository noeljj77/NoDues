import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type { Assignment, LineKind } from '../domain/types.ts';
import { everyoneAssignments, splitBill, unassignedItemIds } from './splitBill.ts';
import { SplitError, type SplitInput, type SplitLine } from './types.ts';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

function line(id: string, kind: LineKind, amountPaise: number, name = id): SplitLine {
  return { id, kind, name, amountPaise };
}

function caught(fn: () => unknown): SplitError {
  try {
    fn();
  } catch (error) {
    if (error instanceof SplitError) return error;
    throw error;
  }
  throw new Error('expected a SplitError');
}

/** The worked example from the product brief. */
const workedExample: SplitInput = {
  people: [{ id: 'arjun' }, { id: 'bea' }, { id: 'chetan' }],
  lines: [
    line('paneer', 'item', 44000, 'Paneer Tikka'),
    line('naan', 'item', 18000, 'Butter Naan'),
    line('lassi', 'item', 18000, 'Lassi'),
    line('dal', 'item', 26000, 'Dal Makhani'),
    line('cgst', 'tax', 2650, 'CGST 2.5%'),
    line('sgst', 'tax', 2650, 'SGST 2.5%'),
  ],
  assignments: [
    { lineId: 'paneer', personId: 'arjun', shares: 1 },
    { lineId: 'paneer', personId: 'bea', shares: 1 },
    { lineId: 'naan', personId: 'arjun', shares: 2 },
    { lineId: 'naan', personId: 'chetan', shares: 1 },
    { lineId: 'lassi', personId: 'arjun', shares: 1 },
    { lineId: 'lassi', personId: 'chetan', shares: 1 },
    ...everyoneAssignments('dal', [{ id: 'arjun' }, { id: 'bea' }, { id: 'chetan' }]),
  ],
};

describe('splitBill: worked example', () => {
  const result = splitBill(workedExample);
  const byId = Object.fromEntries(result.people.map((p) => [p.personId, p]));

  it('matches the table to the paisa', () => {
    expect(byId.arjun).toMatchObject({ itemsPaise: 51667, chargesPaise: 2584, totalPaise: 54251 });
    expect(byId.bea).toMatchObject({ itemsPaise: 30667, chargesPaise: 1533, totalPaise: 32200 });
    expect(byId.chetan).toMatchObject({ itemsPaise: 23666, chargesPaise: 1183, totalPaise: 24849 });
    expect(result).toMatchObject({ itemsPaise: 106000, chargesPaise: 5300, totalPaise: 111300 });
  });

  it('gives the Dal’s 2 leftover paise to Arjun and Bea', () => {
    const dal = (id: string) => byId[id]?.items.find((i) => i.lineId === 'dal')?.paise;
    expect([dal('arjun'), dal('bea'), dal('chetan')]).toEqual([8667, 8667, 8666]);
  });

  it('itemises each person’s share with their units', () => {
    expect(byId.arjun?.items).toEqual([
      { lineId: 'paneer', name: 'Paneer Tikka', shares: 1, totalShares: 2, paise: 22000 },
      { lineId: 'naan', name: 'Butter Naan', shares: 2, totalShares: 3, paise: 12000 },
      { lineId: 'lassi', name: 'Lassi', shares: 1, totalShares: 2, paise: 9000 },
      { lineId: 'dal', name: 'Dal Makhani', shares: 1, totalShares: 3, paise: 8667 },
    ]);
    expect(byId.bea?.items.map((i) => i.lineId)).toEqual(['paneer', 'dal']);
  });

  it('keeps the people in the order they were added', () => {
    expect(result.people.map((p) => p.personId)).toEqual(['arjun', 'bea', 'chetan']);
  });
});

describe('splitBill: charges', () => {
  const two = [{ id: 'a' }, { id: 'b' }];

  it('spreads service charge, discount and round-off with the tax', () => {
    const result = splitBill({
      people: two,
      lines: [
        line('x', 'item', 30000),
        line('y', 'item', 10000),
        line('sc', 'service', 4000),
        line('gst', 'tax', 2000),
        line('disc', 'discount', -6000),
        line('ro', 'roundoff', -25),
      ],
      assignments: [
        { lineId: 'x', personId: 'a', shares: 1 },
        { lineId: 'y', personId: 'b', shares: 1 },
      ],
    });
    // Charges net to -25 paise, spread 3:1.
    expect(result.people.map((p) => p.chargesPaise)).toEqual([-19, -6]);
    expect(result.people.map((p) => p.totalPaise)).toEqual([29981, 9994]);
    expect(result.totalPaise).toBe(39975);
  });

  it('spreads charges equally when nobody had a priced item', () => {
    const result = splitBill({
      people: two,
      lines: [line('cover', 'item', 0), line('entry', 'other', 1001)],
      assignments: everyoneAssignments('cover', two),
    });
    expect(result.people.map((p) => p.totalPaise)).toEqual([501, 500]);
  });

  it('charges nothing to someone who had no items', () => {
    const result = splitBill({
      people: [...two, { id: 'c' }],
      lines: [line('x', 'item', 10000), line('gst', 'tax', 500)],
      assignments: everyoneAssignments('x', two),
    });
    expect(result.people[2]).toMatchObject({
      items: [],
      itemsPaise: 0,
      chargesPaise: 0,
      totalPaise: 0,
    });
  });

  it('adds up repeated assignments for the same person', () => {
    const result = splitBill({
      people: two,
      lines: [line('x', 'item', 900)],
      assignments: [
        { lineId: 'x', personId: 'a', shares: 1 },
        { lineId: 'x', personId: 'a', shares: 1 },
        { lineId: 'x', personId: 'b', shares: 1 },
      ],
    });
    expect(result.people.map((p) => p.totalPaise)).toEqual([600, 300]);
  });
});

describe('splitBill: problems', () => {
  const people = [{ id: 'a' }, { id: 'b' }];

  it('needs at least one person', () => {
    expect(caught(() => splitBill({ people: [], lines: [], assignments: [] })).code).toBe(
      'no_people',
    );
  });

  it('blocks results while items are unassigned and says which', () => {
    const input: SplitInput = {
      people,
      lines: [line('x', 'item', 100), line('y', 'item', 200), line('t', 'tax', 10)],
      assignments: [
        { lineId: 'x', personId: 'a', shares: 1 },
        { lineId: 'y', personId: 'b', shares: 0 },
      ],
    };
    expect(unassignedItemIds(input)).toEqual(['y']);
    const error = caught(() => splitBill(input));
    expect(error.code).toBe('unassigned_items');
    expect(error.lineIds).toEqual(['y']);
  });

  it('rejects a discount bigger than the bill', () => {
    const error = caught(() =>
      splitBill({
        people,
        lines: [line('x', 'item', 100), line('d', 'discount', -101)],
        assignments: everyoneAssignments('x', people),
      }),
    );
    expect(error.code).toBe('negative_total');
  });

  it.each<[string, SplitInput, string]>([
    [
      'a fractional amount',
      { people, lines: [line('x', 'item', 10.5)], assignments: everyoneAssignments('x', people) },
      'bad_amount',
    ],
    [
      'a negative item',
      { people, lines: [line('x', 'item', -100)], assignments: everyoneAssignments('x', people) },
      'bad_amount',
    ],
    [
      'fractional shares',
      {
        people,
        lines: [line('x', 'item', 100)],
        assignments: [{ lineId: 'x', personId: 'a', shares: 0.5 }],
      },
      'bad_shares',
    ],
    [
      'a person not in the split',
      {
        people,
        lines: [line('x', 'item', 100)],
        assignments: [{ lineId: 'x', personId: 'zed', shares: 1 }],
      },
      'unknown_person',
    ],
    [
      'a tax line given to someone',
      {
        people,
        lines: [line('x', 'item', 100), line('t', 'tax', 5)],
        assignments: [
          ...everyoneAssignments('x', people),
          { lineId: 't', personId: 'a', shares: 1 },
        ],
      },
      'unknown_line',
    ],
    [
      'the same person twice',
      { people: [{ id: 'a' }, { id: 'a' }], lines: [], assignments: [] },
      'duplicate_person',
    ],
  ])('rejects %s', (_label, input, code) => {
    expect(caught(() => splitBill(input)).code).toBe(code);
  });
});

// Random bills: up to 8 people, 15 items, and any mix of tax, service charge,
// other charges, a discount and a round-off.
interface RandomBill {
  input: SplitInput;
  lineTotal: number;
}

const randomBill: fc.Arbitrary<RandomBill> = fc
  .integer({ min: 1, max: 8 })
  .chain((peopleCount) =>
    fc.record({
      peopleCount: fc.constant(peopleCount),
      items: fc.array(
        fc.record({
          amount: fc.integer({ min: 0, max: 5_000_000 }),
          shares: fc
            .array(fc.integer({ min: 0, max: 5 }), {
              minLength: peopleCount,
              maxLength: peopleCount,
            })
            .filter((s) => s.some((x) => x > 0)),
        }),
        { maxLength: 15 },
      ),
      charges: fc.array(
        fc.oneof(
          fc.record({
            kind: fc.constantFrom<LineKind>('tax', 'service', 'other'),
            amount: fc.integer({ min: 0, max: 1_000_000 }),
          }),
          fc.record({
            kind: fc.constant<LineKind>('roundoff'),
            amount: fc.integer({ min: -99, max: 99 }),
          }),
        ),
        { maxLength: 6 },
      ),
      discountPermille: fc.integer({ min: 0, max: 1000 }),
    }),
  )
  .map(({ peopleCount, items, charges, discountPermille }) => {
    const people = Array.from({ length: peopleCount }, (_, i) => ({ id: `p${String(i)}` }));
    const lines: SplitLine[] = [];
    const assignments: Assignment[] = [];
    items.forEach((item, i) => {
      const id = `item${String(i)}`;
      lines.push(line(id, 'item', item.amount));
      item.shares.forEach((shares, p) => {
        if (shares > 0) assignments.push({ lineId: id, personId: `p${String(p)}`, shares });
      });
    });
    charges.forEach((c, i) => lines.push(line(`charge${String(i)}`, c.kind, c.amount)));
    const subtotal = sum(items.map((i) => i.amount));
    const discount = Math.floor((subtotal * discountPermille) / 1000);
    if (discount > 0) lines.push(line('discount', 'discount', -discount));
    return {
      input: { people, lines, assignments },
      lineTotal: sum(lines.map((l) => l.amountPaise)),
    };
  });

describe('splitBill: 10,000 random bills', () => {
  it('always adds up to the bill total, to the paisa', async () => {
    await fc.assert(
      fc.property(randomBill, ({ input, lineTotal }) => {
        fc.pre(lineTotal >= 0);
        const result = splitBill(input);
        expect(result.totalPaise).toBe(lineTotal);
        expect(sum(result.people.map((p) => p.totalPaise))).toBe(lineTotal);
        for (const p of result.people) {
          expect(p.totalPaise).toBe(p.itemsPaise + p.chargesPaise);
          expect(p.itemsPaise).toBe(sum(p.items.map((i) => i.paise)));
        }
      }),
      { numRuns: 10_000 },
    );
  });

  it('never asks anyone to pay less than nothing', async () => {
    await fc.assert(
      fc.property(randomBill, ({ input, lineTotal }) => {
        fc.pre(lineTotal >= 0);
        for (const p of splitBill(input).people) expect(p.totalPaise).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 10_000 },
    );
  });

  it('keeps everyone within one paisa of their exact share of the charges', async () => {
    await fc.assert(
      fc.property(randomBill, ({ input, lineTotal }) => {
        fc.pre(lineTotal >= 0);
        const result = splitBill(input);
        const s = BigInt(result.itemsPaise);
        fc.pre(s > 0n);
        for (const p of result.people) {
          // |charges - C·items/S| < 1  ⇔  |charges·S - C·items| < S
          const error =
            BigInt(p.chargesPaise) * s - BigInt(result.chargesPaise) * BigInt(p.itemsPaise);
          expect(error < 0n ? -error : error).toBeLessThan(s);
        }
      }),
      { numRuns: 10_000 },
    );
  });

  it('gives the same answer every time', async () => {
    await fc.assert(
      fc.property(randomBill, ({ input, lineTotal }) => {
        fc.pre(lineTotal >= 0);
        expect(splitBill(input)).toEqual(splitBill(input));
      }),
      { numRuns: 1_000 },
    );
  });
});
