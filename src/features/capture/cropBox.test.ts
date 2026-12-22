import { describe, expect, it } from 'vitest';
import { MIN_CROP, moveCorner, turnCrop, WHOLE_PHOTO } from './cropBox.ts';

describe('cropping a photo', () => {
  it('moves one corner and leaves the opposite one where it was', () => {
    const box = moveCorner(WHOLE_PHOTO, 'top left', 0.25, 0.5);
    expect(box).toEqual({ x: 0.25, y: 0.5, w: 0.75, h: 0.5 });
    expect(moveCorner(box, 'bottom right', -0.25, -0.25)).toEqual({
      x: 0.25,
      y: 0.5,
      w: 0.5,
      h: 0.25,
    });
  });

  it('stays on the photo and never closes up', () => {
    expect(moveCorner(WHOLE_PHOTO, 'bottom right', 3, 3)).toEqual(WHOLE_PHOTO);
    const small = moveCorner(WHOLE_PHOTO, 'top right', -3, 3);
    expect(small.w).toBeCloseTo(MIN_CROP);
    expect(small.h).toBeCloseTo(MIN_CROP);
  });

  it('keeps the same part of the photo through four quarter turns', () => {
    const box = { x: 0.25, y: 0.5, w: 0.5, h: 0.25 };
    expect(turnCrop(box)).toEqual({ x: 0.25, y: 0.25, w: 0.25, h: 0.5 });
    expect(turnCrop(turnCrop(turnCrop(turnCrop(box))))).toEqual(box);
  });
});
