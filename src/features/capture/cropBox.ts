/** The part of a photo to keep, as fractions of its width and height. */
export interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const WHOLE_PHOTO: CropBox = { x: 0, y: 0, w: 1, h: 1 };

export const CORNERS = ['top left', 'top right', 'bottom left', 'bottom right'] as const;
export type Corner = (typeof CORNERS)[number];

/** The smallest crop, so the corners never meet. */
export const MIN_CROP = 0.15;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Moves one corner by a fraction of the photo's size, staying on the photo. */
export function moveCorner(box: CropBox, corner: Corner, dx: number, dy: number): CropBox {
  const right = box.x + box.w;
  const bottom = box.y + box.h;
  const next = { ...box };
  if (corner.endsWith('left')) {
    next.x = clamp(box.x + dx, 0, right - MIN_CROP);
    next.w = right - next.x;
  } else next.w = clamp(right + dx, box.x + MIN_CROP, 1) - box.x;
  if (corner.startsWith('top')) {
    next.y = clamp(box.y + dy, 0, bottom - MIN_CROP);
    next.h = bottom - next.y;
  } else next.h = clamp(bottom + dy, box.y + MIN_CROP, 1) - box.y;
  return next;
}

/** The same part of the photo after a quarter turn clockwise. */
export function turnCrop({ x, y, w, h }: CropBox): CropBox {
  return { x: 1 - (y + h), y: x, w: h, h: w };
}
