// Reads every test bill photo with the app's own bill reader, in WebKit, and saves
// what it read to tests/fixtures/bills/<name>.ocr.json for the parser tests.
// Run: node scripts/read-test-bills.mjs [--tesseract] [name ...]
// With --tesseract it uses only the backup reader and writes <name>.tesseract.json.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit } from '@playwright/test';
import { createServer } from 'vite';

const photoDir = fileURLToPath(new URL('../tests/fixtures/photos/', import.meta.url));
const billDir = fileURLToPath(new URL('../tests/fixtures/bills/', import.meta.url));
const args = process.argv.slice(2);
const tesseract = args.includes('--tesseract');
const wanted = args.filter((arg) => !arg.startsWith('--'));
const names = readdirSync(photoDir)
  .filter((file) => file.endsWith('.jpg'))
  .map((file) => basename(file, '.jpg'))
  .filter((name) => wanted.length === 0 || wanted.includes(name));

/** Keeps the files small: four decimals is a tenth of a pixel on a 1600 px photo. */
const round = (_key, value) => (typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value);

const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await webkit.launch();
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5199/');
  for (const name of names) {
    const base64 = readFileSync(`${photoDir}${name}.jpg`).toString('base64');
    const result = await page.evaluate(
      async ([data, backup]) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const blob = new Blob([bytes], { type: 'image/jpeg' });
        if (!backup) {
          const { readBillPhoto } = await import('/src/ocr/index.ts');
          return readBillPhoto(blob);
        }
        const { fitWithin, prepareBill, toGray } = await import('/src/ocr/imagePrep.ts');
        const { readWithTesseract } = await import('/src/ocr/tesseract.ts');
        const bitmap = await createImageBitmap(blob);
        const { width, height } = fitWithin(bitmap.width, bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0, width, height);
        const { data: rgba } = context.getImageData(0, 0, width, height);
        const { image, angle } = prepareBill(toGray(rgba, width, height));
        return readWithTesseract(image, angle, () => {});
      },
      [base64, tesseract],
    );
    result.ms = 0;
    writeFileSync(
      `${billDir}${name}.${tesseract ? 'tesseract' : 'ocr'}.json`,
      JSON.stringify(result, round, 1) + '\n',
    );
    console.log(`${name}: ${String(result.lines.length)} lines`);
  }
} finally {
  await browser.close();
  await server.close();
}
