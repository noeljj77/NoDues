import type { EditorLine, Paise } from '../domain/types.ts';
import { parseRupees } from './money.ts';

/** The line's signed amount in paise, or null while what's typed isn't a valid price. */
export function lineAmount(line: EditorLine): Paise | null {
  const price = parseRupees(line.price);
  if (price === null) return null;
  if (line.kind === 'item') return price * line.qty;
  return line.negative && price !== 0 ? -price : price;
}
