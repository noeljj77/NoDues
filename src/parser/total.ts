import type { Paise } from '../domain/types.ts';

export type TotalCheck =
  | { status: 'match'; linesPaise: Paise }
  /** `gapPaise` is always positive: how far the lines are below or above the printed total. */
  | { status: 'short' | 'over'; linesPaise: Paise; gapPaise: Paise }
  /** No printed total to check against. */
  | { status: 'unknown'; linesPaise: Paise };

/** Compares what the lines add up to with the total printed on the bill. */
export function checkTotal(amounts: readonly Paise[], printedTotalPaise: Paise | null): TotalCheck {
  const linesPaise = amounts.reduce((sum, amount) => sum + amount, 0);
  if (printedTotalPaise === null) return { status: 'unknown', linesPaise };
  const gap = printedTotalPaise - linesPaise;
  if (gap === 0) return { status: 'match', linesPaise };
  return { status: gap > 0 ? 'short' : 'over', linesPaise, gapPaise: Math.abs(gap) };
}
