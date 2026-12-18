import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { buildUpiUri } from './uri.ts';
import { renderUpiQrSvg } from './qr.ts';

/** Draws the SVG's path back into pixels (4 px per module) and decodes it like a scanner would. */
function decode(svg: string): string | null {
  const viewBox = /viewBox="0 0 (\d+) \d+"/.exec(svg);
  const d = /<path fill="#000" d="([^"]*)"/.exec(svg);
  if (!viewBox?.[1] || d?.[1] === undefined) throw new Error('unexpected SVG');

  const modules = Number(viewBox[1]);
  const scale = 4;
  const width = modules * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);

  for (const [, x, y, w] of d[1].matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let mx = Number(x); mx < Number(x) + Number(w); mx++) {
      for (let py = Number(y) * scale; py < (Number(y) + 1) * scale; py++) {
        for (let px = mx * scale; px < (mx + 1) * scale; px++) {
          const i = (py * width + px) * 4;
          pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
        }
      }
    }
  }
  return jsQR(pixels, width, width)?.data ?? null;
}

describe('renderUpiQrSvg', () => {
  const uri = buildUpiUri({
    payeeVpa: 'arjun@okicici',
    payeeName: 'Arjun',
    amountPaise: 32200,
    note: 'NoDues: Barbeque Nation 18 Dec',
  });

  it('scans back to exactly the UPI link', () => {
    expect(decode(renderUpiQrSvg(uri, { label: 'QR' }))).toBe(uri);
  });

  it('scans for long names and notes too', () => {
    const long = buildUpiUri({
      payeeVpa: 'arjun.kumar.sharma-1990@okhdfcbank',
      payeeName: 'Arjun Kumar Sharma & Family Trust Account Holder',
      amountPaise: 1234567,
      note: 'NoDues: The Very Long Name Of A Rooftop Bar 18 Dec',
    });
    expect(decode(renderUpiQrSvg(long, { label: 'QR' }))).toBe(long);
  });

  it('is dark on white with a quiet zone', () => {
    const svg = renderUpiQrSvg(uri, { label: 'QR' });
    expect(svg).toContain('<rect width="');
    expect(svg).toContain('fill="#fff"');
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 (\d+) \1"/);
    // Nothing is drawn in the first 4 rows or columns.
    for (const [, x, y] of svg.matchAll(/M(\d+) (\d+)h/g)) {
      expect(Number(x)).toBeGreaterThanOrEqual(4);
      expect(Number(y)).toBeGreaterThanOrEqual(4);
    }
  });

  it('is labelled for screen readers, with the label escaped', () => {
    const svg = renderUpiQrSvg(uri, { label: 'Pay "A&B" ₹322.00' });
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Pay &#34;A&#38;B&#34; ₹322.00"');
  });
});
