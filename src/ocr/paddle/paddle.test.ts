import { describe, expect, it } from 'vitest';
import { boxesFromProbMap, detInput, detInputSize } from './detect.ts';
import { classLabels, ctcDecode, parseDictionary, recInput, REC_HEIGHT } from './recognize.ts';
import { groupIntoLines } from '../lines.ts';
import type { OcrWord } from '../types.ts';

describe('detector input', () => {
  it('fits the photo within the limit in multiples of 32', () => {
    expect(detInputSize(1200, 1600)).toEqual({ width: 960, height: 1280 });
    expect(detInputSize(100, 50)).toEqual({ width: 96, height: 64 });
    expect(detInputSize(10, 10)).toEqual({ width: 32, height: 32 });
  });

  it('normalises white paper per channel', () => {
    const data = detInput({ width: 2, height: 2, data: new Uint8ClampedArray(4).fill(255) }, 2, 2);
    expect(data).toHaveLength(12);
    expect(data[0]).toBeCloseTo((1 - 0.485) / 0.229);
    expect(data[11]).toBeCloseTo((1 - 0.406) / 0.225);
  });
});

describe('boxes from the probability map', () => {
  function map(width: number, height: number, rects: [number, number, number, number, number][]) {
    const prob = new Float32Array(width * height);
    for (const [x, y, w, h, p] of rects) {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) prob[j * width + i] = p;
    }
    return prob;
  }

  it('finds each patch of text, top to bottom, grown back out', () => {
    const prob = map(100, 60, [
      [50, 40, 30, 6, 0.9],
      [10, 10, 40, 8, 0.95],
    ]);
    const boxes = boxesFromProbMap(prob, 100, 60);
    expect(boxes).toHaveLength(2);
    const [first, second] = boxes;
    // 40 × 8 grows by 40·8·1.5 / 96 = 5 on each side.
    expect(first).toMatchObject({ x: 5, y: 5, w: 50, h: 18 });
    expect(first?.score).toBeCloseTo(0.95);
    expect(second?.y).toBeLessThan(40);
    expect(second?.x).toBeLessThan(50);
  });

  it('drops faint patches and specks', () => {
    const prob = map(50, 50, [
      [5, 5, 20, 6, 0.4],
      [30, 30, 2, 2, 0.99],
    ]);
    expect(boxesFromProbMap(prob, 50, 50)).toEqual([]);
  });

  it('keeps boxes inside the map', () => {
    const boxes = boxesFromProbMap(map(40, 20, [[0, 0, 40, 6, 0.9]]), 40, 20);
    expect(boxes[0]).toMatchObject({ x: 0, y: 0, w: 40 });
  });
});

describe('recogniser', () => {
  it('crops a box into a 48-pixel strip that keeps its shape', () => {
    const image = { width: 200, height: 100, data: new Uint8ClampedArray(20000).fill(255) };
    const { data, width } = recInput(image, { x: 10, y: 10, w: 160, h: 24 });
    expect(width).toBe(320);
    expect(data).toHaveLength(3 * REC_HEIGHT * 320);
    expect(data[0]).toBe(1);
  });

  it('reads the dictionary, keeping a space character', () => {
    expect(parseDictionary('0\n1\n \n')).toEqual(['0', '1', ' ']);
    expect(parseDictionary('\n0\n1\n')).toEqual(['0', '1']);
    expect(parseDictionary('a\r\nb')).toEqual(['a', 'b']);
  });

  it('labels classes with blank first and a space last when there is room', () => {
    expect(classLabels(['a', 'b'], 4)).toEqual(['', 'a', 'b', ' ']);
    expect(classLabels(['a', 'b'], 3)).toEqual(['', 'a', 'b']);
    expect(() => classLabels(['a', 'b'], 9)).toThrow();
  });

  it('decodes CTC output, dropping blanks and repeats', () => {
    const labels = ['', 'h', 'i', ' '];
    // Steps: h h blank i i blank i
    const steps = [1, 1, 0, 2, 2, 0, 2];
    const scores = new Float32Array(steps.length * 4);
    steps.forEach((c, t) => {
      scores[t * 4 + c] = 0.9;
      scores[t * 4 + ((c + 1) % 4)] = 0.1;
    });
    const { text, confidence } = ctcDecode(scores, steps.length, 4, labels);
    expect(text).toBe('hii');
    expect(confidence).toBeCloseTo(0.9);
  });

  it('softmaxes logits when the model gives them', () => {
    const scores = new Float32Array([0, 5, 0, 0]);
    const { text, confidence } = ctcDecode(scores, 1, 4, ['', 'x', 'y', ' ']);
    expect(text).toBe('x');
    expect(confidence).toBeCloseTo(Math.exp(5) / (Math.exp(5) + 3));
  });
});

describe('grouping words into lines', () => {
  const word = (text: string, x: number, y: number, h = 0.02, confidence = 0.9): OcrWord => ({
    text,
    confidence,
    bbox: { x, y, w: 0.1, h },
  });

  it('joins words on the same printed line, left to right', () => {
    const lines = groupIntoLines([
      word('440.00', 0.8, 0.301),
      word('Paneer Tikka', 0.05, 0.3),
      word('2', 0.5, 0.305, 0.02, 0.6),
      word('Butter Naan', 0.05, 0.35),
    ]);
    expect(lines.map((l) => l.text)).toEqual(['Paneer Tikka 2 440.00', 'Butter Naan']);
    expect(lines[0]?.confidence).toBe(0.6);
    expect(lines[0]?.bbox.x).toBe(0.05);
    expect(lines[0]?.bbox.w).toBeCloseTo(0.85);
  });

  it('keeps close but separate lines apart', () => {
    const lines = groupIntoLines([word('A', 0, 0.1), word('B', 0, 0.115)]);
    expect(lines).toHaveLength(2);
  });

  it('skips empty readings and smudges', () => {
    expect(groupIntoLines([word('  ', 0, 0), word('~~', 0, 0.5, 0.02, 0.1)])).toEqual([]);
  });
});
