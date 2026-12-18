import type { BBox } from '../domain/types.ts';

/** The smallest box round all the given boxes, skipping missing ones; null if there are none. */
export function unionBoxes(boxes: readonly (BBox | null)[]): BBox | null {
  const present = boxes.filter((box): box is BBox => box !== null);
  if (present.length === 0) return null;
  const x = Math.min(...present.map((b) => b.x));
  const y = Math.min(...present.map((b) => b.y));
  const right = Math.max(...present.map((b) => b.x + b.w));
  const bottom = Math.max(...present.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}
