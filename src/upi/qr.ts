import { create } from 'qrcode';

export interface UpiQrOptions {
  /** Accessible name for the image, e.g. "UPI QR code to pay Arjun ₹322.00". */
  label: string;
}

/** Blank modules kept around the code; scanners need at least 4. */
const QUIET_ZONE = 4;

const escapeXml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);

/** The dark modules of a `upi://pay` QR code as an SVG path, in a square `size` modules wide. */
export function upiQrPath(uri: string): { size: number; path: string } {
  const { modules } = create(uri, { errorCorrectionLevel: 'M' });
  const { size, data } = modules;

  let path = '';
  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      if (!data[row * size + col]) {
        col++;
        continue;
      }
      const start = col;
      while (col < size && data[row * size + col]) col++;
      const run = col - start;
      path += `M${String(start + QUIET_ZONE)} ${String(row + QUIET_ZONE)}h${String(run)}v1h-${String(run)}z`;
    }
  }
  return { size: size + QUIET_ZONE * 2, path };
}

/**
 * Renders a `upi://pay` link as a QR code SVG string.
 *
 * Always dark on white, whatever the app theme, because some scanners can't
 * read light-on-dark codes. Each row of dark modules is drawn as runs in one
 * path, so the SVG is small and has no gaps between modules. It scales to any
 * size with `width`/`height` set by CSS.
 *
 * Error correction is M: enough for a phone screen at an angle or with glare,
 * while keeping the code coarse enough to scan from a distance.
 */
export function renderUpiQrSvg(uri: string, { label }: UpiQrOptions): string {
  const { size: full, path } = upiQrPath(uri);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(full)} ${String(full)}"`,
    ` role="img" aria-label="${escapeXml(label)}" shape-rendering="crispEdges">`,
    `<rect width="${String(full)}" height="${String(full)}" fill="#fff"/>`,
    `<path fill="#000" d="${path}"/>`,
    `</svg>`,
  ].join('');
}
