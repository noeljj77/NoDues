import type { ReadLine } from './types.ts';

const codes = 'AED USD EUR GBP SAR QAR OMR KWD BHD SGD MYR THB LKR NPR AUD CAD';
const codePattern = new RegExp(`(?:^|[^A-Z])(${codes.replaceAll(' ', '|')})(?![A-Z])`);
const symbols: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP' };
const symbolPattern = /([$€£])\s?\d/;
const rupees = /₹|\bINR\b|\bRs\b|\bGSTIN\b|\b[CS]GST\b/i;

/**
 * The currency a bill is in, such as "AED", when it isn't rupees; null for rupees or when the
 * bill doesn't say. One mention can be a misread, so it takes two.
 */
export function foreignCurrency(lines: readonly Pick<ReadLine, 'text'>[]): string | null {
  if (lines.some(({ text }) => rupees.test(text))) return null;
  const counts = new Map<string, number>();
  for (const { text } of lines) {
    const dirhams = /(?:^|[^A-Za-z])Dhs?\b/.test(text) ? 'AED' : undefined;
    const found =
      codePattern.exec(text)?.[1] ?? dirhams ?? symbols[symbolPattern.exec(text)?.[1] ?? ''];
    if (found) counts.set(found, (counts.get(found) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top && top[1] >= 2 ? top[0] : null;
}
