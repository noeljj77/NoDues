/**
 * Bill photo preparation: greyscale, contrast stretch, straightening and resizing. Pure functions
 * on plain pixel arrays, so they run the same in a worker, on the main thread and in tests.
 */
import type { GrayImage } from './types.ts';

/** The longest side a photo is shrunk to before reading. */
export const MAX_SIDE = 1600;

/** The size to shrink a width × height photo to so its longest side is at most `max`. */
export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** RGBA pixels (as from a canvas) to greyscale, by perceived brightness. */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; p < data.length; i += 4, p++) {
    data[p] = 0.299 * (rgba[i] ?? 0) + 0.587 * (rgba[i + 1] ?? 0) + 0.114 * (rgba[i + 2] ?? 0);
  }
  return { width, height, data };
}

/** Greyscale back to RGBA, for drawing on a canvas or handing to a reader that wants colour. */
export function toRgba(image: GrayImage): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(image.width * image.height * 4);
  for (let p = 0, i = 0; p < image.data.length; p++, i += 4) {
    const v = image.data[p] ?? 0;
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Stretches brightness so the darkest 1% of pixels become black and the brightest 1% white.
 * Faded thermal-paper bills come out with dark text on a white background.
 */
export function stretchContrast(image: GrayImage, clip = 0.01): GrayImage {
  const histogram = new Uint32Array(256);
  for (const v of image.data) histogram[v] = (histogram[v] ?? 0) + 1;
  const cut = Math.floor(image.data.length * clip);
  let low = 0;
  for (let seen = 0; low < 255; low++) {
    seen += histogram[low] ?? 0;
    if (seen > cut) break;
  }
  let high = 255;
  for (let seen = 0; high > 0; high--) {
    seen += histogram[high] ?? 0;
    if (seen > cut) break;
  }
  if (high - low < 16) return image;
  const range = high - low;
  const data = new Uint8ClampedArray(image.data.length);
  for (let p = 0; p < data.length; p++) {
    data[p] = (((image.data[p] ?? 0) - low) * 255) / range;
  }
  return { width: image.width, height: image.height, data };
}

/** Bilinear sample at (x, y); outside the image counts as white paper. */
function sample(image: GrayImage, x: number, y: number): number {
  const { width, height, data } = image;
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return 255;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const fx = x - x0;
  const fy = y - y0;
  const top = (data[y0 * width + x0] ?? 255) * (1 - fx) + (data[y0 * width + x1] ?? 255) * fx;
  const bottom = (data[y1 * width + x0] ?? 255) * (1 - fx) + (data[y1 * width + x1] ?? 255) * fx;
  return top * (1 - fy) + bottom * fy;
}

/** Resizes to exactly width × height, averaging when shrinking a lot so thin strokes survive. */
export function resizeGray(image: GrayImage, width: number, height: number): GrayImage {
  if (width === image.width && height === image.height) return image;
  const data = new Uint8ClampedArray(width * height);
  const sx = image.width / width;
  const sy = image.height / height;
  // Sample a small grid inside each target pixel when shrinking more than 2×.
  const steps = Math.min(4, Math.max(1, Math.floor(Math.max(sx, sy) / 2) + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let j = 0; j < steps; j++) {
        for (let i = 0; i < steps; i++) {
          sum += sample(
            image,
            (x + (i + 0.5) / steps) * sx - 0.5,
            (y + (j + 0.5) / steps) * sy - 0.5,
          );
        }
      }
      data[y * width + x] = sum / (steps * steps);
    }
  }
  return { width, height, data };
}

/** Copies out a rectangle (in pixels), resized to outWidth × outHeight. */
export function cropResize(
  image: GrayImage,
  rect: { x: number; y: number; w: number; h: number },
  outWidth: number,
  outHeight: number,
): GrayImage {
  const data = new Uint8ClampedArray(outWidth * outHeight);
  const sx = rect.w / outWidth;
  const sy = rect.h / outHeight;
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      data[y * outWidth + x] = sample(
        image,
        rect.x + (x + 0.5) * sx - 0.5,
        rect.y + (y + 0.5) * sy - 0.5,
      );
    }
  }
  return { width: outWidth, height: outHeight, data };
}

/** Turns the image by `degrees` clockwise about its centre, keeping its size; corners fill white. */
export function rotateGray(image: GrayImage, degrees: number): GrayImage {
  if (degrees === 0) return image;
  const { width, height } = image;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const data = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Where this output pixel came from: the inverse turn.
      const dx = x - cx;
      const dy = y - cy;
      data[y * width + x] = sample(image, cx + dx * cos + dy * sin, cy - dx * sin + dy * cos);
    }
  }
  return { width, height, data };
}

/**
 * Finds how far the printed lines are tilted, in degrees clockwise, within ±`maxAngle`.
 * Projects the edges of the print onto the vertical at each candidate angle: when the angle matches the
 * tilt, every line of text lands in a few rows and the profile is at its peakiest.
 */
export function estimateSkew(image: GrayImage, maxAngle = 10): number {
  const size = fitWithin(image.width, image.height, 500);
  const small = resizeGray(image, size.width, size.height);
  const { width, height, data } = small;
  // Edges of print: brightness changing sharply between the rows above and below. Unlike a plain
  // darkness test, this ignores a dark table or shadow around the bill.
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 0; x < width; x++) {
      const above = data[(y - 1) * width + x] ?? 255;
      const below = data[(y + 1) * width + x] ?? 255;
      if (Math.abs(above - below) > 60) {
        xs.push(x - width / 2);
        ys.push(y - height / 2);
      }
    }
  }
  if (xs.length < 50) return 0;

  const diag = Math.ceil(Math.hypot(width, height));
  const bins = new Float64Array(diag * 2 + 2);
  const score = (degrees: number) => {
    const rad = (degrees * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    bins.fill(0);
    for (let i = 0; i < xs.length; i++) {
      // Row of the point once the image is turned back by `degrees`.
      const row = Math.round(-(xs[i] ?? 0) * sin + (ys[i] ?? 0) * cos) + diag;
      bins[row] = (bins[row] ?? 0) + 1;
    }
    let total = 0;
    for (const b of bins) total += b * b;
    return total;
  };

  let best = 0;
  let bestScore = score(0);
  for (let a = -maxAngle; a <= maxAngle; a += 0.5) {
    const s = score(a);
    if (s > bestScore * 1.0001) {
      best = a;
      bestScore = s;
    }
  }
  for (let a = best - 0.4; a <= best + 0.4; a += 0.1) {
    const s = score(a);
    if (s > bestScore * 1.0001) {
      best = a;
      bestScore = s;
    }
  }
  const rounded = Math.round(best * 10) / 10;
  // Under a third of a degree isn't worth the blur of resampling.
  return Math.abs(rounded) < 0.3 ? 0 : rounded;
}

/** The whole preparation: greyscale is done by the caller; this stretches and straightens. */
export function prepareBill(image: GrayImage): { image: GrayImage; angle: number } {
  const stretched = stretchContrast(image);
  const skew = estimateSkew(stretched);
  return { image: rotateGray(stretched, -skew), angle: -skew };
}
