import { upiQrPath } from '../../upi/qr.ts';

const WIDTH = 720;

/** Whether this browser can hand an image to the share sheet. */
export function canShareImages(): boolean {
  if (typeof navigator.canShare !== 'function') return false;
  return navigator.canShare({ files: [new File([], 'qr.png', { type: 'image/png' })] });
}

/** A payment QR code as a picture to send, with who and how much written under it. */
export async function qrImage(uri: string, title: string, detail: string): Promise<File> {
  const { size, path } = upiQrPath(uri);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = WIDTH + 110;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  context.textAlign = 'center';
  context.font = '600 40px system-ui, sans-serif';
  context.fillText(title, WIDTH / 2, WIDTH + 14, WIDTH - 60);
  context.font = '30px system-ui, sans-serif';
  context.fillText(detail, WIDTH / 2, WIDTH + 64, WIDTH - 60);
  // Whole pixels per module keep the code's edges sharp.
  const scale = Math.floor(WIDTH / size);
  const margin = Math.floor((WIDTH - size * scale) / 2);
  context.translate(margin, margin);
  context.scale(scale, scale);
  context.fill(new Path2D(path));
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
  if (!blob) throw new Error('The QR code could not be drawn.');
  return new File([blob], 'upi-qr.png', { type: 'image/png' });
}
