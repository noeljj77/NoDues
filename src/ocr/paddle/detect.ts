/**
 * PaddleOCR text detection (DB) around the model: building its input and turning its probability
 * map into boxes. Pure functions; the worker runs the model between them.
 */
import { resizeGray } from '../imagePrep.ts';
import type { GrayImage } from '../types.ts';

/** Longest side the detector sees. Bigger finds smaller print but takes longer. */
export const DET_MAX_SIDE = 1280;

const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

/** A box in pixels, with the detector's mean confidence inside it. */
export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

/** The detector's input size: within the limit, each side a multiple of 32. */
export function detInputSize(width: number, height: number, max = DET_MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  const round32 = (n: number) => Math.max(32, Math.round((n * scale) / 32) * 32);
  return { width: round32(width), height: round32(height) };
}

/** The detector's input tensor data, [1, 3, height, width], normalised per channel. */
export function detInput(image: GrayImage, width: number, height: number): Float32Array {
  const resized = resizeGray(image, width, height);
  const plane = width * height;
  const out = new Float32Array(plane * 3);
  for (let c = 0; c < 3; c++) {
    const mean = MEAN[c] ?? 0;
    const std = STD[c] ?? 1;
    for (let p = 0; p < plane; p++) {
      out[c * plane + p] = ((resized.data[p] ?? 255) / 255 - mean) / std;
    }
  }
  return out;
}

export interface BoxOptions {
  /** A pixel is text when its probability is above this. */
  threshold?: number;
  /** A region is kept when its mean probability is above this. */
  boxThreshold?: number;
  /** How far to grow each region back out; the model is trained on shrunken text. */
  unclipRatio?: number;
  /** Regions thinner than this, in map pixels, are dropped as specks. */
  minSize?: number;
}

/**
 * Turns the probability map (height × width, row by row) into text boxes, top to bottom.
 * Each connected patch of likely-text pixels becomes one box, grown by the unclip ratio.
 */
export function boxesFromProbMap(
  prob: Float32Array,
  width: number,
  height: number,
  { threshold = 0.3, boxThreshold = 0.6, unclipRatio = 1.5, minSize = 3 }: BoxOptions = {},
): PixelBox[] {
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  const boxes: PixelBox[] = [];

  for (let start = 0; start < prob.length; start++) {
    if (seen[start] || (prob[start] ?? 0) <= threshold) continue;
    seen[start] = 1;
    stack.push(start);
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let sum = 0;
    let count = 0;
    while (stack.length > 0) {
      const p = stack.pop() ?? 0;
      const x = p % width;
      const y = (p - x) / width;
      sum += prob[p] ?? 0;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const neighbours = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y < height - 1 ? p + width : -1,
      ];
      for (const n of neighbours) {
        if (n >= 0 && !seen[n] && (prob[n] ?? 0) > threshold) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }

    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    if (Math.min(w, h) < minSize) continue;
    const score = sum / count;
    if (score < boxThreshold) continue;
    // Grow by area × ratio ÷ perimeter, as the DB paper's unclip does for a rectangle.
    const d = (w * h * unclipRatio) / (2 * (w + h));
    const x0 = Math.max(0, minX - d);
    const y0 = Math.max(0, minY - d);
    const x1 = Math.min(width, maxX + 1 + d);
    const y1 = Math.min(height, maxY + 1 + d);
    boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, score });
  }

  return boxes.sort((a, b) => a.y - b.y || a.x - b.x);
}
