import type { Paise } from '../domain/types.ts';

export type TotalCheck =
  | { status: 'match' }
  /** `gapPaise` is always positive: how far the lines are below or above the printed total. */
  | { status: 'short' | 'over'; gapPaise: Paise }
  /** No printed total to check against. */
  | { status: 'unknown' };

/** Compares what the lines add up to with the total printed on the bill. */
export function checkTotal(linesPaise: Paise, printedTotalPaise: Paise | null): TotalCheck {
  if (printedTotalPaise === null) return { status: 'unknown' };
  const gap = printedTotalPaise - linesPaise;
  if (gap === 0) return { status: 'match' };
  return { status: gap > 0 ? 'short' : 'over', gapPaise: Math.abs(gap) };
}
