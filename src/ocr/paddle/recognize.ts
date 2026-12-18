/**
 * PaddleOCR text recognition (CTC) around the model: cropping a box into its input and decoding
 * its output into text. Pure functions; the worker runs the model between them.
 */
import { cropResize } from '../imagePrep.ts';
import type { GrayImage } from '../types.ts';

/** The recogniser reads strips 48 pixels tall. */
export const REC_HEIGHT = 48;
const REC_MIN_WIDTH = 16;
const REC_MAX_WIDTH = 2400;

/** The recogniser's input for one box: [1, 3, 48, width], scaled to -1…1. */
export function recInput(
  image: GrayImage,
  rect: { x: number; y: number; w: number; h: number },
): { data: Float32Array; width: number } {
  const width = Math.min(
    REC_MAX_WIDTH,
    Math.max(REC_MIN_WIDTH, Math.ceil((REC_HEIGHT * rect.w) / Math.max(1, rect.h))),
  );
  const strip = cropResize(image, rect, width, REC_HEIGHT);
  const plane = width * REC_HEIGHT;
  const data = new Float32Array(plane * 3);
  for (let p = 0; p < plane; p++) {
    const v = (strip.data[p] ?? 255) / 127.5 - 1;
    data[p] = v;
    data[plane + p] = v;
    data[2 * plane + p] = v;
  }
  return { data, width };
}

/**
 * The model's character list, one per line. Empty lines are dropped: some copies of the list start
 * with one as a stand-in for CTC's blank, which would shift every character by one.
 */
export function parseDictionary(text: string): string[] {
  return text.split(/\r?\n/).filter((c) => c !== '');
}

/**
 * The label for each output class: class 0 is CTC's "nothing here", then the dictionary, then a
 * space when the model has one more class than that.
 */
export function classLabels(dictionary: string[], classes: number): string[] {
  const labels = ['', ...dictionary];
  if (classes === labels.length + 1) labels.push(' ');
  if (classes !== labels.length) {
    throw new Error(
      `The reader has ${String(classes)} classes but ${String(labels.length)} labels.`,
    );
  }
  return labels;
}

/**
 * Greedy CTC decoding of [steps × classes] scores: the likeliest class at each step, dropping
 * "nothing here" and repeats. Confidence is the mean probability of the characters kept.
 */
export function ctcDecode(
  scores: Float32Array,
  steps: number,
  classes: number,
  labels: string[],
): { text: string; confidence: number } {
  let text = '';
  let confidenceSum = 0;
  let kept = 0;
  let previous = -1;
  for (let t = 0; t < steps; t++) {
    const row = t * classes;
    let best = 0;
    let bestScore = -Infinity;
    let rawSum = 0;
    let rowMin = Infinity;
    for (let c = 0; c < classes; c++) {
      const s = scores[row + c] ?? 0;
      rawSum += s;
      if (s < rowMin) rowMin = s;
      if (s > bestScore) {
        best = c;
        bestScore = s;
      }
    }
    // Models exported with softmax give probabilities already; otherwise softmax the logits.
    let probability = bestScore;
    if (rowMin < 0 || Math.abs(rawSum - 1) > 0.01) {
      let total = 0;
      for (let c = 0; c < classes; c++) total += Math.exp((scores[row + c] ?? 0) - bestScore);
      probability = 1 / total;
    }
    if (best !== 0 && best !== previous) {
      text += labels[best] ?? '';
      confidenceSum += probability;
      kept++;
    }
    previous = best;
  }
  return { text: text.trim(), confidence: kept === 0 ? 0 : confidenceSum / kept };
}
