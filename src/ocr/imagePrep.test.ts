import { describe, expect, it } from 'vitest';
import {
  cropResize,
  estimateSkew,
  fitWithin,
  prepareBill,
  resizeGray,
  rotateGray,
  stretchContrast,
  toGray,
  toRgba,
} from './imagePrep.ts';
import type { GrayImage } from './types.ts';

function blank(width: number, height: number, value = 255): GrayImage {
  return { width, height, data: new Uint8ClampedArray(width * height).fill(value) };
}

/** A fake bill: rows of dark dashes like printed words, on white. */
function fakeBill(width = 400, height = 600): GrayImage {
  const image = blank(width, height);
  for (let line = 40; line < height - 40; line += 28) {
    for (let x = 30; x < width - 30; x++) {
      if (x % 40 > 30) continue; // gaps between words
      for (let y = line; y < line + 9; y++) image.data[y * width + x] = 20;
    }
  }
  return image;
}

describe('fitWithin', () => {
  it('shrinks the longest side to the limit and never enlarges', () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('greyscale', () => {
  it('weights green most, like the eye', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
    expect([...toGray(rgba, 3, 1).data]).toEqual([76, 150, 29]);
  });

  it('round-trips through RGBA', () => {
    const gray = { width: 2, height: 1, data: new Uint8ClampedArray([10, 200]) };
    expect([...toGray(toRgba(gray), 2, 1).data]).toEqual([10, 200]);
  });
});

describe('stretchContrast', () => {
  it('turns faded grey text on grey paper into black on white', () => {
    const image = blank(100, 100, 180);
    for (let p = 0; p < 2000; p++) image.data[p] = 120;
    const out = stretchContrast(image);
    expect(out.data[0]).toBe(0);
    expect(out.data[9999]).toBe(255);
  });

  it('leaves a flat image alone', () => {
    const image = blank(10, 10, 200);
    expect(stretchContrast(image)).toBe(image);
  });
});

describe('resizing and cropping', () => {
  it('keeps the average brightness when shrinking', () => {
    const image = blank(100, 100);
    for (let p = 0; p < 5000; p++) image.data[p] = 0;
    const small = resizeGray(image, 10, 10);
    const mean = small.data.reduce((s, v) => s + v, 0) / small.data.length;
    expect(mean).toBeGreaterThan(110);
    expect(mean).toBeLessThan(145);
  });

  it('crops the asked-for rectangle', () => {
    const image = blank(100, 100);
    for (let y = 20; y < 40; y++) for (let x = 50; x < 90; x++) image.data[y * 100 + x] = 0;
    const crop = cropResize(image, { x: 50, y: 20, w: 40, h: 20 }, 20, 10);
    expect(Math.max(...crop.data.slice(22, 38))).toBeLessThan(10);
  });
});

describe('straightening', () => {
  it('finds no tilt on a straight bill', () => {
    expect(estimateSkew(fakeBill())).toBe(0);
  });

  it.each([3, -4.5, 7])('finds a %s° tilt to within half a degree', (tilt) => {
    expect(Math.abs(estimateSkew(rotateGray(fakeBill(), tilt)) - tilt)).toBeLessThanOrEqual(0.5);
  });

  it('ignores a dark table around the bill', () => {
    const bill = rotateGray(fakeBill(), 4);
    const photo = blank(600, 900, 120);
    for (let y = 0; y < bill.height; y++) {
      for (let x = 0; x < bill.width; x++) {
        photo.data[(y + 150) * 600 + x + 100] = bill.data[y * bill.width + x] ?? 255;
      }
    }
    expect(Math.abs(estimateSkew(photo) - 4)).toBeLessThanOrEqual(0.5);
  });

  it('turns a tilted bill back level', () => {
    const { image, angle } = prepareBill(rotateGray(fakeBill(), 5));
    expect(angle).toBeCloseTo(-5, 0);
    expect(Math.abs(estimateSkew(image))).toBeLessThanOrEqual(0.5);
  });

  it('gives up on a page with nothing printed', () => {
    expect(estimateSkew(blank(200, 200))).toBe(0);
  });
});
