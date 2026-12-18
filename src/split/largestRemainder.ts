import type { Paise } from '../domain/types.ts';
import { assertPaise } from '../lib/money.ts';

/**
 * Divides `total` paise in proportion to `weights` so the parts add up to
 * `total` exactly (the largest remainder method).
 *
 * Each part starts as the floor of its exact share. The paise left over are
 * handed out one at a time to the parts with the largest fractional remainder;
 * ties go to the larger weight, then to the earlier index. A negative total is
 * divided as its absolute value and negated, so a discount is spread the same way.
 *
 * Products use BigInt, so there are no floats and no overflow.
 *
 * @param weights Non-negative whole numbers with a positive sum.
 */
export function largestRemainder(total: Paise, weights: readonly number[]): Paise[] {
  assertPaise(total, 'total');
  if (weights.length === 0) throw new RangeError('weights must not be empty');
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new RangeError(`weights must be non-negative whole numbers, got ${String(w)}`);
    }
  }

  if (total < 0) return largestRemainder(-total, weights).map((part) => (part === 0 ? 0 : -part));

  const weightSum = weights.reduce((sum, w) => sum + BigInt(w), 0n);
  if (weightSum === 0n) throw new RangeError('weights must not all be zero');

  const bigTotal = BigInt(total);
  const parts = weights.map((w) => {
    const product = bigTotal * BigInt(w);
    return { base: product / weightSum, remainder: product % weightSum };
  });

  const assigned = parts.reduce((sum, p) => sum + p.base, 0n);
  let leftover = Number(bigTotal - assigned);

  const order = weights
    .map((_, index) => index)
    .sort((a, b) => {
      const pa = parts[a];
      const pb = parts[b];
      const wa = weights[a];
      const wb = weights[b];
      if (!pa || !pb || wa === undefined || wb === undefined) return 0;
      if (pa.remainder !== pb.remainder) return pa.remainder > pb.remainder ? -1 : 1;
      if (wa !== wb) return wb - wa;
      return a - b;
    });

  const result = parts.map((p) => Number(p.base));
  for (const index of order) {
    if (leftover === 0) break;
    result[index] = (result[index] ?? 0) + 1;
    leftover -= 1;
  }
  return result;
}
