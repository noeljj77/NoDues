import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { largestRemainder } from './largestRemainder.ts';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

describe('largestRemainder', () => {
  it('splits evenly when it can', () => {
    expect(largestRemainder(900, [1, 1, 1])).toEqual([300, 300, 300]);
  });

  it('gives leftover paise to the people added first when shares are equal', () => {
    // ₹260 of Dal Makhani between three: 2 paise left over go to the first two.
    expect(largestRemainder(26000, [1, 1, 1])).toEqual([8667, 8667, 8666]);
  });

  it('splits by units', () => {
    // 3 Butter Naan at ₹60: 2 to Arjun, 1 to Chetan.
    expect(largestRemainder(18000, [2, 0, 1])).toEqual([12000, 0, 6000]);
  });

  it('breaks a remainder tie by the larger weight', () => {
    // The worked example's ₹53 of tax: Arjun and Bea tie on 0.35 paise; Arjun's base is larger.
    expect(largestRemainder(5300, [51667, 30667, 23666])).toEqual([2584, 1533, 1183]);
  });

  it('gives the leftover to the largest fraction, not the first person', () => {
    expect(largestRemainder(10, [1, 2])).toEqual([3, 7]);
    // 16.67, 16.67, 66.67: all three fractions tie, so the larger weight wins, then the first person.
    expect(largestRemainder(100, [1, 1, 4])).toEqual([17, 16, 67]);
  });

  it('never gives a paisa to a zero weight', () => {
    expect(largestRemainder(1, [0, 1, 1])).toEqual([0, 1, 0]);
  });

  it('spreads a negative total, such as a discount, the same way', () => {
    expect(largestRemainder(-26000, [1, 1, 1])).toEqual([-8667, -8667, -8666]);
    expect(largestRemainder(-1, [1, 1])).toEqual([-1, 0]);
  });

  it('handles zero and a single weight', () => {
    expect(largestRemainder(0, [3, 4])).toEqual([0, 0]);
    expect(largestRemainder(12345, [7])).toEqual([12345]);
  });

  it('copes with amounts whose products overflow a float', () => {
    const total = 9_000_000_000_000; // ₹90,000 crore
    const parts = largestRemainder(total, [3_000_000_001, 7_000_000_003]);
    expect(sum(parts)).toBe(total);
  });

  it('rejects bad input', () => {
    expect(() => largestRemainder(100, [])).toThrow(RangeError);
    expect(() => largestRemainder(100, [0, 0])).toThrow(RangeError);
    expect(() => largestRemainder(100, [1, -1])).toThrow(RangeError);
    expect(() => largestRemainder(100, [1.5, 1])).toThrow(RangeError);
    expect(() => largestRemainder(10.5, [1, 1])).toThrow(RangeError);
  });

  const weightsArb = fc
    .array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 12 })
    .filter((ws) => ws.some((w) => w > 0));
  const totalArb = fc.integer({ min: -100_000_000, max: 100_000_000 });

  it('always adds up exactly', async () => {
    await fc.assert(
      fc.property(totalArb, weightsArb, (total, weights) => {
        expect(sum(largestRemainder(total, weights))).toBe(total);
      }),
      { numRuns: 10_000 },
    );
  });

  it('keeps every part within one paisa of its exact share', async () => {
    await fc.assert(
      fc.property(totalArb, weightsArb, (total, weights) => {
        const weightSum = BigInt(sum(weights));
        largestRemainder(total, weights).forEach((part, i) => {
          // |part - total·w/W| < 1  ⇔  |part·W - total·w| < W
          const error = BigInt(part) * weightSum - BigInt(total) * BigInt(weights[i] ?? 0);
          expect(error < 0n ? -error : error).toBeLessThan(weightSum);
        });
      }),
      { numRuns: 10_000 },
    );
  });

  it('gives equal weights parts at most one paisa apart', async () => {
    await fc.assert(
      fc.property(
        totalArb,
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 1, max: 9 }),
        (total, n, w) => {
          const parts = largestRemainder(total, Array<number>(n).fill(w));
          expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
        },
      ),
    );
  });
});
