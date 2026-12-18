import { describe, expect, it } from 'vitest';
import { clampView, fitRegion, regionFor, zoomAbout } from './photoView.ts';

const window = { width: 300, height: 200 };
const canvas = { width: 300, height: 450 };

describe('regionFor', () => {
  it('frames the whole bill when nothing is selected', () => {
    const region = regionFor(
      [
        { x: 0.2, y: 0.3, w: 0.5, h: 0.02 },
        { x: 0.25, y: 0.6, w: 0.5, h: 0.02 },
      ],
      null,
    );
    expect(region?.x).toBeCloseTo(0.17);
    expect(region?.w).toBeCloseTo(0.61);
    expect(region?.y).toBeCloseTo(0.28);
    expect(regionFor([], null)).toBeNull();
  });

  it('frames a selected line with room above and below', () => {
    const line = { x: 0.2, y: 0.5, w: 0.6, h: 0.02 };
    const region = regionFor([line], line);
    expect(region?.x).toBeCloseTo(0.17);
    expect(region?.y).toBeCloseTo(0.47);
    expect(region?.w).toBeCloseTo(0.66);
    expect(region?.h).toBeCloseTo(0.08);
  });
});

describe('fitRegion', () => {
  it('centres a line in the window', () => {
    const view = fitRegion({ x: 0.2, y: 0.5, w: 0.5, h: 0.04 }, window, canvas, 'centre');
    expect(view.scale).toBeCloseTo(2);
    // The line's middle lands in the middle of the window.
    expect(0.45 * canvas.width * view.scale + view.x).toBeCloseTo(150);
    expect(0.52 * canvas.height * view.scale + view.y).toBeCloseTo(100);
  });

  it('puts the top of the bill at the top', () => {
    const view = fitRegion({ x: 0.1, y: 0.2, w: 0.8, h: 0.6 }, window, canvas, 'top');
    expect(view.scale).toBeCloseTo(1.25);
    expect(view.y).toBeCloseTo(-0.2 * 450 * 1.25);
  });

  it('never zooms out past the photo or in past the limit', () => {
    expect(fitRegion({ x: 0, y: 0, w: 1, h: 1 }, window, canvas, 'centre').scale).toBe(1);
    expect(fitRegion({ x: 0.5, y: 0.5, w: 0.01, h: 0.001 }, window, canvas, 'centre').scale).toBe(
      5,
    );
  });
});

describe('clampView', () => {
  it('keeps the photo over the window', () => {
    expect(clampView({ scale: 2, x: 50, y: -2000 }, window, canvas)).toEqual({
      scale: 2,
      x: 0,
      y: 200 - 900,
    });
  });

  it('centres a photo smaller than the window', () => {
    expect(clampView({ scale: 1, x: 40, y: 40 }, { width: 300, height: 600 }, canvas)).toEqual({
      scale: 1,
      x: 0,
      y: 75,
    });
  });
});

describe('zoomAbout', () => {
  it('keeps the pinched point still', () => {
    const view = zoomAbout({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 });
    expect(view).toEqual({ scale: 2, x: -100, y: -50 });
  });
});
