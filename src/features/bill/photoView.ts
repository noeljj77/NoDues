import type { BBox } from '../../domain/types.ts';

export interface Size {
  width: number;
  height: number;
}

/** How the photo sits in a window: scaled from its top-left corner, then moved by x and y px. */
export interface View {
  scale: number;
  x: number;
  y: number;
}

export const MAX_SCALE = 5;

/** The part of the photo to show: the selected line with a line or two round it, or the whole bill. */
export function regionFor(boxes: readonly BBox[], selected: BBox | null): BBox | null {
  if (selected) {
    return {
      x: selected.x - 0.03,
      y: selected.y - selected.h * 1.5,
      w: selected.w + 0.06,
      h: selected.h * 4,
    };
  }
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x - 0.03, y: y - 0.02, w: right - x + 0.06, h: bottom - y + 0.04 };
}

/** Keeps the photo covering the window: no gaps at the edges unless it is smaller than the window. */
export function clampView(view: View, window: Size, canvas: Size): View {
  const scale = Math.min(Math.max(view.scale, 1), MAX_SCALE);
  const width = canvas.width * scale;
  const height = canvas.height * scale;
  const clamp = (value: number, room: number) =>
    room >= 0 ? room / 2 : Math.min(0, Math.max(room, value));
  return {
    scale,
    x: clamp(view.x, window.width - width),
    y: clamp(view.y, window.height - height),
  };
}

/**
 * The view that shows `region` (fractions of the photo) as large as fits, up to MAX_SCALE. With
 * `align` 'top' the region's top edge sits at the top of the window, for a first look at a long
 * bill; with 'centre' it sits in the middle, for one line.
 */
export function fitRegion(region: BBox, window: Size, canvas: Size, align: 'top' | 'centre'): View {
  const byWidth = window.width / (region.w * canvas.width);
  const byHeight = window.height / (region.h * canvas.height);
  const scale = Math.min(
    Math.max(align === 'top' ? byWidth : Math.min(byWidth, byHeight), 1),
    MAX_SCALE,
  );
  const x = window.width / 2 - (region.x + region.w / 2) * canvas.width * scale;
  const y =
    align === 'top'
      ? -region.y * canvas.height * scale
      : window.height / 2 - (region.y + region.h / 2) * canvas.height * scale;
  return clampView({ scale, x, y }, window, canvas);
}

/** Zooms by `factor` about a point in the window, keeping that point of the photo under it. */
export function zoomAbout(view: View, factor: number, point: { x: number; y: number }): View {
  const scale = Math.min(Math.max(view.scale * factor, 1), MAX_SCALE);
  const ratio = scale / view.scale;
  return {
    scale,
    x: point.x - (point.x - view.x) * ratio,
    y: point.y - (point.y - view.y) * ratio,
  };
}
