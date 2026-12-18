// Renders the printed-bill test photos in tests/fixtures/photos.
// Run: node scripts/make-test-bills.mjs
import { fileURLToPath } from 'node:url';
import { webkit } from '@playwright/test';

const out = fileURLToPath(new URL('../tests/fixtures/photos/', import.meta.url));
const W = 38;
const pad = (left, right) => left + ' '.repeat(Math.max(1, W - left.length - right.length)) + right;
const centre = (s) => ' '.repeat(Math.floor((W - s.length) / 2)) + s;
const rule = '-'.repeat(W);
const items = [
  ['Paneer Tikka', 2, '220.00', '440.00'],
  ['Butter Naan', 4, '60.00', '240.00'],
  ['Dal Makhani', 1, '280.00', '280.00'],
  ['Jeera Rice', 2, '150.00', '300.00'],
  ['Masala Chaas', 3, '70.00', '210.00'],
  ['Gulab Jamun', 2, '90.00', '180.00'],
];
const item = ([name, qty, rate, amount]) =>
  name.padEnd(17) + String(qty).padStart(3) + rate.padStart(9) + amount.padStart(9);
const text = [
  centre('HOTEL SAGAR RATNA'),
  centre('MG Road, Bengaluru 560001'),
  centre('GSTIN: 29ABCDE1234F1Z5'),
  'Bill No: 4521            Table: 7',
  'Date: 18/12/2026      Time: 20:41',
  rule,
  'Item'.padEnd(17) + 'Qty'.padStart(3) + 'Rate'.padStart(9) + 'Amount'.padStart(9),
  rule,
  ...items.map(item),
  rule,
  pad('Sub Total', '1650.00'),
  pad('CGST 2.5%', '41.25'),
  pad('SGST 2.5%', '41.25'),
  pad('Round Off', '-0.50'),
  pad('Grand Total', '1732.00'),
  rule,
  centre('Thank you! Visit again'),
].join('\n');

const html = (
  rotate,
) => `<!doctype html><html><body style="margin:0;background:#8a7f72;width:900px;height:1300px;display:grid;place-items:center">
<pre style="margin:0;transform:rotate(${rotate}deg);background:#fbfaf6;padding:36px 30px;font:21px/1.5 'Courier New',monospace;color:#222;box-shadow:0 6px 30px #0006">${text}</pre>
</body></html>`;

const browser = await webkit.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1300 } });
for (const [name, rotate] of [
  ['clear-bill', 0],
  ['tilted-bill', 4],
]) {
  await page.setContent(html(rotate));
  await page.screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 88 });
}
await browser.close();
