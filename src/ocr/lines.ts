import type { BBox } from '../domain/types.ts';
import type { OcrLine, OcrWord } from './types.ts';

function union(boxes: BBox[]): BBox {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Words the reader is less sure of than this are dropped as smudges and stray marks. */
export const MIN_WORD_CONFIDENCE = 0.3;

/**
 * Groups words into printed lines, dropping empty and smudge readings. A word joins a line when at least half of the shorter of the
 * two overlaps vertically, so "Paneer Tikka", "2" and "440.00" spread across a bill become one
 * line. Lines come out top to bottom, words left to right.
 */
export function groupIntoLines(words: OcrWord[]): OcrLine[] {
  const rows: { top: number; bottom: number; words: OcrWord[] }[] = [];
  const byMiddle = [...words]
    .filter((w) => w.text.trim() !== '' && w.confidence >= MIN_WORD_CONFIDENCE)
    .sort((a, b) => a.bbox.y + a.bbox.h / 2 - (b.bbox.y + b.bbox.h / 2));

  for (const word of byMiddle) {
    const top = word.bbox.y;
    const bottom = word.bbox.y + word.bbox.h;
    let bestRow: (typeof rows)[number] | undefined;
    let bestOverlap = 0;
    for (const row of rows) {
      const overlap = Math.min(bottom, row.bottom) - Math.max(top, row.top);
      const shorter = Math.min(bottom - top, row.bottom - row.top);
      if (overlap >= shorter / 2 && overlap > bestOverlap) {
        bestRow = row;
        bestOverlap = overlap;
      }
    }
    if (bestRow) {
      bestRow.words.push(word);
    } else {
      rows.push({ top, bottom, words: [word] });
    }
  }

  return rows
    .map((row) => {
      const sorted = row.words.sort((a, b) => a.bbox.x - b.bbox.x);
      return {
        text: sorted.map((w) => w.text.trim()).join(' '),
        confidence: Math.min(...sorted.map((w) => w.confidence)),
        bbox: union(sorted.map((w) => w.bbox)),
        words: sorted,
      };
    })
    .sort((a, b) => a.bbox.y - b.bbox.y);
}
