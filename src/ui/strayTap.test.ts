import { describe, expect, it } from 'vitest';
import { isStrayTap, type Tap } from './strayTap.ts';

const tap = (control: string | null, at: number, x = 100, y = 200): Tap => ({ control, at, x, y });

describe('isStrayTap', () => {
  it('ignores a quick second tap on something that moved under the finger', () => {
    const removeArjun = tap('Remove Arjun', 1000);
    expect(isStrayTap(removeArjun, tap('Remove Bea', 1000))).toBe(true);
    expect(isStrayTap(removeArjun, tap('Remove Bea', 1300, 106, 195))).toBe(true);
    expect(isStrayTap(tap(null, 1000), tap('Add people', 1200))).toBe(true);
  });

  it('lets every other tap through', () => {
    const plus = tap('Increase', 1000);
    expect(isStrayTap(null, plus)).toBe(false);
    expect(isStrayTap(plus, tap('Increase', 1050))).toBe(false);
    expect(isStrayTap(plus, tap('Decrease', 1100, 160))).toBe(false);
    expect(isStrayTap(plus, tap('Remove Bea', 1500))).toBe(false);
  });
});
