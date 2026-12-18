// Renders the printed-bill test photos in tests/fixtures/photos and writes what each
// bill really says to tests/fixtures/bills/<name>.expected.json.
// Run: node scripts/make-test-bills.mjs
// Then read them with the real bill reader: node scripts/read-test-bills.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { webkit } from '@playwright/test';

const photoDir = fileURLToPath(new URL('../tests/fixtures/photos/', import.meta.url));
const billDir = fileURLToPath(new URL('../tests/fixtures/bills/', import.meta.url));

/** Paise as "1650.00", or "1,650.00" with `commas`, or "1650" with `whole`. */
function money(paise, { commas = false, whole = false } = {}) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  let rupees = String(Math.trunc(abs / 100));
  if (commas) rupees = Number(rupees).toLocaleString('en-IN');
  if (whole) return sign + rupees;
  return `${sign}${rupees}.${String(abs % 100).padStart(2, '0')}`;
}

/** A percentage of `paise`, rounded half up to the paisa. `pct` is in tenths: 25 is 2.5%. */
const percent = (paise, tenths) => Math.round((paise * tenths) / 1000);

/**
 * Each bill: its items as [name, qty, rate in paise], its charges worked out from the
 * subtotal, and how it is printed and photographed. Restaurants are made up.
 */
const bills = [
  {
    name: 'clear-bill',
    restaurant: 'HOTEL SAGAR RATNA',
    header: ['MG Road, Bengaluru 560001', 'GSTIN: 29ABCDE1234F1Z5'],
    meta: ['Bill No: 4521            Table: 7', 'Date: 18/12/2026      Time: 20:41'],
    layout: 'qty-rate-amount',
    items: [
      ['Paneer Tikka', 2, 22000],
      ['Butter Naan', 4, 6000],
      ['Dal Makhani', 1, 28000],
      ['Jeera Rice', 2, 15000],
      ['Masala Chaas', 3, 7000],
      ['Gulab Jamun', 2, 9000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Thank you! Visit again'],
  },
  { like: 'clear-bill', name: 'tilted-bill', rotate: 4 },
  {
    name: 'cafe',
    restaurant: 'BREW & BLOOM CAFE',
    header: ['12th Main, Indiranagar', 'Ph: 080 4123 5566'],
    meta: ['Order #A-118        Cashier: Rhea', '18-12-2026 16:05'],
    layout: 'qty-amount',
    items: [
      ['Cappuccino', 2, 19000],
      ['Cold Brew', 1, 22000],
      ['Avocado Toast', 1, 34000],
      ['Blueberry Muffin', 2, 14000],
      ['Hazelnut Latte', 1, 23000],
    ],
    subtotal: 'Subtotal',
    charges: (sub) => [
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round off',
    total: 'Total',
    footer: ['Follow us @brewandbloom', 'See you soon!'],
    font: 'Consolas',
  },
  {
    name: 'dhaba',
    restaurant: 'AMRITSARI HIGHWAY DHABA',
    header: ['NH 44, Murthal, Sonipat', 'FSSAI Lic No: 10819004000123'],
    meta: ['Bill: 2290   Table: 14', 'Date: 18/12/26'],
    layout: 'qty-first',
    whole: true,
    items: [
      ['Aloo Paratha', 4, 7000],
      ['Paneer Paratha', 2, 9000],
      ['White Butter', 2, 3000],
      ['Dal Tadka', 1, 18000],
      ['Lassi', 3, 6000],
      ['Chai', 4, 2000],
    ],
    subtotal: null,
    charges: () => [],
    total: 'Total',
    footer: ['Dhanyavaad! Phir aana'],
    rotate: -2,
  },
  {
    name: 'service-charge',
    restaurant: 'THE SPICE ROUTE KITCHEN',
    header: ['Level 2, Phoenix Mall, Pune', 'GSTIN 27AAQFS1234M1ZP'],
    meta: ['Bill No: SRK/2026/8812', 'Steward: Imran    Pax: 4', 'Date 18/12/2026 21:30'],
    layout: 'qty-rate-amount',
    commas: true,
    width: 42,
    items: [
      ['Tandoori Prawns', 1, 89500],
      ['Mutton Rogan Josh', 1, 64500],
      ['Chicken Biryani', 2, 42500],
      ['Garlic Naan', 4, 9500],
      ['Fresh Lime Soda', 3, 14500],
      ['Kulfi Falooda', 2, 22500],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => {
      const sc = percent(sub, 100);
      return [
        ['Service Charge 10%', 'service', sc],
        ['CGST 2.5%', 'tax', percent(sub + sc, 25)],
        ['SGST 2.5%', 'tax', percent(sub + sc, 25)],
      ];
    },
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Service charge is optional', 'Thank you for dining with us'],
  },
  {
    name: 'discount',
    restaurant: 'SLICE STREET PIZZERIA',
    header: ['Koramangala 5th Block', 'GSTIN: 29AAKCS7788Q1Z2'],
    meta: ['Inv No: 1093   18/12/2026 19:12'],
    layout: 'qty-rate-amount',
    items: [
      ['Margherita 12in', 1, 49900],
      ['Farmhouse 12in', 1, 59900],
      ['Garlic Bread', 2, 15900],
      ['Coke 500ml', 3, 6000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => {
      const off = percent(sub, 100);
      return [
        ['Discount 10%', 'discount', -off],
        ['CGST 2.5%', 'tax', percent(sub - off, 25)],
        ['SGST 2.5%', 'tax', percent(sub - off, 25)],
      ];
    },
    roundOff: 'Round Off',
    total: 'Net Amount',
    footer: ['Happy hours 4-7pm daily'],
    font: 'Lucida Console',
    size: 19,
  },
  {
    name: 'igst',
    restaurant: 'COASTAL CURRY HOUSE',
    header: ['Calangute, North Goa', 'GSTIN 30AAHFC4455K1ZA'],
    meta: ['Bill No 771      Table 3', '18 Dec 2026  13:48'],
    layout: 'qty-rate-amount',
    items: [
      ['Fish Thali', 2, 38000],
      ['Prawn Curry Rice', 1, 42000],
      ['Kokum Sherbet', 3, 9000],
      ['Bebinca', 1, 18000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [['IGST 5%', 'tax', percent(sub, 50)]],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Thank you, come again'],
  },
  {
    name: 'crumpled',
    restaurant: 'KEBAB GALI',
    header: ['Jama Masjid Road, Delhi'],
    meta: ['Bill 5521  Tbl 2  18/12/26 22:10'],
    layout: 'qty-rate-amount',
    items: [
      ['Seekh Kebab', 2, 24000],
      ['Galouti Kebab', 1, 28000],
      ['Rumali Roti', 6, 2500],
      ['Mutton Nihari', 1, 36000],
      ['Phirni', 2, 8000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Thank You'],
    rotate: -3,
    warp: true,
  },
  {
    name: 'skewed',
    restaurant: 'GOLDEN WOK KITCHEN',
    header: ['Park Street, Kolkata 700016'],
    meta: ['KOT 88   Bill 3012   Table 9', 'Date: 18/12/2026'],
    layout: 'qty-rate-amount',
    items: [
      ['Veg Manchow Soup', 2, 15000],
      ['Chilli Chicken', 1, 32000],
      ['Hakka Noodles', 2, 22000],
      ['Veg Fried Rice', 1, 21000],
      ['Honey Chilli Pot', 1, 24000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['S.C. 5%', 'service', percent(sub, 50)],
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'R/O',
    total: 'Grand Total',
    footer: ['Thank you'],
    rotate: 8,
  },
  {
    name: 'faded-thermal',
    restaurant: 'MADRAS FILTER HOUSE',
    header: ['T Nagar, Chennai 600017'],
    meta: ['Bill:0412  Counter 1', '18/12/2026 08:42'],
    layout: 'qty-amount',
    items: [
      ['Ghee Roast Dosa', 1, 12000],
      ['Idli Vada', 2, 7000],
      ['Pongal', 1, 8000],
      ['Filter Coffee', 3, 4000],
    ],
    subtotal: null,
    charges: (sub) => [['GST 5%', 'tax', percent(sub, 50)]],
    roundOff: 'Round Off',
    total: 'Total',
    footer: ['Total Qty: 7', 'Thank you. Visit again'],
    faded: true,
    size: 19,
  },
  {
    name: 'shadow',
    restaurant: 'BIRYANI DARBAR',
    header: ['Tolichowki, Hyderabad', 'Ph: 040 2356 7788'],
    meta: ['Bill No: 6634   Date: 18/12/2026'],
    layout: 'qty-rate-amount',
    items: [
      ['Chicken Dum Biryani', 2, 32000],
      ['Mutton Biryani', 1, 42000],
      ['Mirchi Ka Salan', 1, 9000],
      ['Double Ka Meetha', 2, 11000],
      ['Irani Chai', 4, 3000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Thank you'],
    width: 42,
    shadow: true,
  },
  {
    name: 'two-line',
    restaurant: 'ANNAPOORNA MEALS',
    header: ['Gandhi Nagar, Madurai'],
    meta: ['Bill No: 2231', 'Date: 18-12-2026 Time: 12:55'],
    layout: 'two-line',
    items: [
      ['Full Meals', 3, 15000],
      ['Curd Rice', 1, 8000],
      ['Parotta', 4, 3000],
      ['Chicken Chettinad', 1, 26000],
      ['Rose Milk', 2, 5000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round Off',
    total: 'Total',
    footer: ['Items: 11', 'Thank you. Visit again'],
  },
  {
    name: 'amount-only',
    restaurant: 'SWEET TOOTH BAKERY',
    header: ['Bandra West, Mumbai'],
    meta: ['18/12/2026  17:20   Inv 9081'],
    layout: 'amount',
    items: [
      ['Black Forest Slice', 1, 16000],
      ['Chocolate Eclair', 1, 9000],
      ['Veg Puff', 1, 4500],
      ['Cold Coffee', 1, 15000],
    ],
    subtotal: 'Subtotal',
    charges: (sub) => [
      ['CGST 9%', 'tax', percent(sub, 90)],
      ['SGST 9%', 'tax', percent(sub, 90)],
    ],
    roundOff: 'Round off',
    total: 'Amount Payable',
    footer: ['No returns on food items'],
    font: 'Consolas',
  },
  {
    name: 'tax-with-base',
    restaurant: 'GREEN LEAF VEG',
    header: ['Jayanagar 4th Block, Bengaluru', 'GSTIN: 29AAFFG1188L1ZK'],
    meta: ['Bill No: 1177    Table: 5'],
    layout: 'qty-rate-amount',
    items: [
      ['Veg Thali', 2, 26000],
      ['Rava Dosa', 1, 11000],
      ['Bisi Bele Bath', 1, 12000],
      ['Badam Milk', 2, 7000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      [`CGST 2.5% on ${money(sub)}`, 'tax', percent(sub, 25)],
      [`SGST 2.5% on ${money(sub)}`, 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Thank you'],
    width: 42,
  },
  {
    name: 'packing',
    restaurant: 'ROLL & BOWL EXPRESS',
    header: ['HSR Layout Sector 2'],
    meta: ['Takeaway  Order 3341', '18/12/2026 20:02'],
    layout: 'qty-rate-amount',
    items: [
      ['Chicken Kathi Roll', 2, 16000],
      ['Paneer Roll', 1, 14000],
      ['Rice Bowl Teriyaki', 1, 22000],
      ['Lemon Iced Tea', 2, 9000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['Packing Charges', 'other', 3000],
      ['GST 5%', 'tax', percent(sub + 3000, 50)],
    ],
    roundOff: 'Round Off',
    total: 'Total',
    footer: ['Order online and save'],
    font: 'Lucida Console',
    size: 19,
    rotate: 1.5,
  },
  {
    name: 'bar',
    restaurant: 'HILL TOP BAR & GRILL',
    header: ['Old Madras Road, Bengaluru'],
    meta: ['Bill No: HT-2214    Table: 11', 'Captain: Suresh   Pax: 3'],
    layout: 'qty-rate-amount',
    commas: true,
    width: 42,
    items: [
      ['Pint Lager', 4, 32000],
      ['Chilli Paneer', 1, 34000],
      ['Peri Peri Fries', 2, 22000],
      ['Grilled Fish', 1, 58000],
      ['Virgin Mojito', 2, 19000],
    ],
    subtotal: 'Sub Total',
    charges: () => [
      ['VAT 20% on Liquor', 'tax', 25600],
      ['CGST 2.5% on Food', 'tax', 4350],
      ['SGST 2.5% on Food', 'tax', 4350],
    ],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Drink responsibly'],
  },
  {
    name: 'tiffin',
    restaurant: 'KAVERI UDUPI TIFFINS',
    header: ['Malleshwaram 8th Cross'],
    meta: ['Bill 0098  18/12/2026 07:55'],
    layout: 'qty-first',
    items: [
      ['Masala Dosa', 2, 9000],
      ['Kesari Bath', 1, 5000],
      ['Coffee', 3, 2500],
    ],
    subtotal: null,
    charges: () => [],
    total: 'Net Amount',
    footer: ['Total Qty 6', 'Thank You Visit Again'],
    size: 22,
  },
  {
    name: 'big-order',
    restaurant: 'PUNJAB GRILL HOUSE',
    header: ['Sector 18, Noida', 'GSTIN 09AAGFP5566R1Z1', 'FSSAI 12719055000456'],
    meta: ['Bill No: 9921   Table: 21', 'Date: 18/12/2026   Time: 21:05'],
    layout: 'qty-rate-amount',
    commas: true,
    width: 42,
    items: [
      ['Murgh Malai Tikka', 2, 42000],
      ['Tandoori Chicken', 1, 52000],
      ['Amritsari Kulcha', 4, 9000],
      ['Butter Chicken', 2, 48000],
      ['Dal Bukhara', 1, 39000],
      ['Laccha Paratha', 6, 8000],
      ['Veg Pulao', 2, 26000],
      ['Sweet Lassi', 4, 12000],
      ['Gulab Jamun', 3, 9000],
      ['Mineral Water', 4, 4000],
    ],
    subtotal: 'Sub Total',
    charges: (sub) => [
      ['Service Charge 5%', 'service', percent(sub, 50)],
      ['CGST 2.5%', 'tax', percent(sub, 25)],
      ['SGST 2.5%', 'tax', percent(sub, 25)],
    ],
    roundOff: 'Round Off',
    total: 'Grand Total',
    footer: ['Thank you! Please visit again'],
    size: 19,
  },
  {
    name: 'combo-discount',
    restaurant: 'BURGER BARN',
    header: ['Salt Lake Sector V, Kolkata'],
    meta: ['Order 5590   18/12/2026 14:22'],
    layout: 'qty-amount',
    items: [
      ['Classic Burger', 2, 18900],
      ['Crispy Chicken', 1, 22900],
      ['Peri Fries Large', 2, 12900],
      ['Chocolate Shake', 2, 16900],
    ],
    subtotal: 'Item Total',
    charges: (sub) => {
      const off = 10000;
      return [
        ['Disc (FLAT100)', 'discount', -off],
        ['CGST 2.5%', 'tax', percent(sub - off, 25)],
        ['SGST 2.5%', 'tax', percent(sub - off, 25)],
      ];
    },
    roundOff: 'Round Off',
    total: 'Bill Amount',
    footer: ['Rate us on the app'],
    rotate: -5,
  },
];

const defaults = {
  width: 38,
  font: 'Courier New',
  size: 21,
  rotate: 0,
  commas: false,
  whole: false,
};

for (const bill of bills)
  if (bill.like) Object.assign(bill, { ...bills.find((b) => b.name === bill.like), ...bill });

function render(bill) {
  const b = { ...defaults, ...bill };
  const W = b.width;
  const fmt = (paise) => money(paise, { commas: b.commas, whole: b.whole });
  const pad = (left, right) =>
    left + ' '.repeat(Math.max(1, W - left.length - right.length)) + right;
  const centre = (s) => ' '.repeat(Math.max(0, Math.floor((W - s.length) / 2))) + s;
  const rule = '-'.repeat(W);
  const nameW = W - 21;

  const items = b.items.map(([name, qty, rate]) => ({ name, qty, rate, amount: qty * rate }));
  const sub = items.reduce((s, i) => s + i.amount, 0);
  const charges = b.charges(sub);
  const beforeRound = sub + charges.reduce((s, [, , a]) => s + a, 0);
  // Halves round down, as on the first test bill.
  const roundOff = b.roundOff ? Math.ceil(beforeRound / 100 - 0.5) * 100 - beforeRound : 0;
  const total = beforeRound + roundOff;

  const head = {
    'qty-rate-amount':
      'Item'.padEnd(nameW) + 'Qty'.padStart(3) + 'Rate'.padStart(9) + 'Amount'.padStart(9),
    'qty-amount': pad('Item'.padEnd(nameW) + '  Qty', 'Amount'),
    'qty-first': pad('Qty  Item', 'Amt'),
    'two-line': pad('Item', 'Amount'),
    amount: pad('Item', 'Amount'),
  }[b.layout];
  const itemRows = items.flatMap(({ name, qty, rate, amount }) => {
    switch (b.layout) {
      case 'qty-rate-amount':
        return [
          name.padEnd(nameW) +
            String(qty).padStart(3) +
            fmt(rate).padStart(9) +
            fmt(amount).padStart(9),
        ];
      case 'qty-amount':
        return [pad(name.padEnd(nameW) + String(qty).padStart(5), fmt(amount))];
      case 'qty-first':
        return [pad(String(qty).padEnd(5) + name, fmt(amount))];
      case 'two-line':
        return [name, pad(`   ${qty} x ${fmt(rate)}`, fmt(amount))];
      case 'amount':
        return [pad(name, fmt(amount))];
    }
  });

  const text = [
    centre(b.restaurant),
    ...b.header.map(centre),
    ...b.meta,
    rule,
    head,
    rule,
    ...itemRows,
    rule,
    ...(b.subtotal ? [pad(b.subtotal, fmt(sub))] : []),
    ...charges.map(([label, , amount]) => pad(label, fmt(amount))),
    ...(roundOff !== 0 ? [pad(b.roundOff, money(roundOff))] : []),
    pad(b.total, fmt(total)),
    rule,
    ...b.footer.map(centre),
  ].join('\n');

  const expected = {
    restaurant: b.restaurant,
    printedTotalPaise: total,
    lines: [
      ...items.map(({ name, qty, rate, amount }) => ({
        kind: 'item',
        name,
        qty,
        unitPaise: rate,
        amountPaise: amount,
      })),
      ...charges.map(([name, kind, amount]) => ({
        kind,
        name,
        qty: 1,
        unitPaise: null,
        amountPaise: amount,
      })),
      ...(roundOff !== 0
        ? [{ kind: 'roundoff', name: b.roundOff, qty: 1, unitPaise: null, amountPaise: roundOff }]
        : []),
    ],
  };
  const sum = expected.lines.reduce((s, l) => s + l.amountPaise, 0);
  if (sum !== total) throw new Error(`${b.name}: lines add up to ${sum}, total is ${total}`);
  return { b, text, expected, rows: text.split('\n').length };
}

const page$ = (b, text, rows) => {
  const lineHeight = b.size * 1.5;
  const height = Math.max(1300, Math.ceil(rows * lineHeight + 320));
  const ink = b.faded ? '#8d8a84' : '#222';
  const paper = b.faded ? '#f4f1ea' : '#fbfaf6';
  const warp = b.warp
    ? `<svg width="0" height="0" style="position:absolute"><filter id="warp"><feTurbulence type="fractalNoise" baseFrequency="0.006" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="14"/></filter></svg>`
    : '';
  const creases = b.warp
    ? `background-image:linear-gradient(172deg,transparent 30%,#0000000d 31%,transparent 33%),linear-gradient(8deg,transparent 58%,#00000012 59%,transparent 61%),linear-gradient(95deg,transparent 45%,#0000000a 46%,transparent 48%);`
    : '';
  const shade = b.shadow
    ? `<div style="position:absolute;inset:0;background:linear-gradient(115deg,transparent 35%,#0000005c 62%,#00000040 100%)"></div>`
    : '';
  return {
    height,
    html: `<!doctype html><html><body style="margin:0;background:#8a7f72;width:900px;height:${height}px;display:grid;place-items:center">${warp}
<div style="position:relative;transform:rotate(${b.rotate}deg);box-shadow:0 6px 30px #0006;${b.warp ? 'filter:url(#warp);' : ''}">
<pre style="margin:0;background:${paper};${creases}padding:36px 30px;font:${b.size}px/1.5 '${b.font}',monospace;color:${ink}">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>${shade}</div>
</body></html>`,
  };
};

const browser = await webkit.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1300 } });
for (const bill of bills) {
  const { b, text, expected, rows } = render(bill);
  const { html, height } = page$(b, text, rows);
  await page.setViewportSize({ width: 900, height });
  await page.setContent(html);
  await page.screenshot({ path: `${photoDir}${b.name}.jpg`, type: 'jpeg', quality: 85 });
  writeFileSync(`${billDir}${b.name}.expected.json`, JSON.stringify(expected, null, 2) + '\n');
  console.log(
    `${b.name}: ${expected.lines.length} lines, total ${money(expected.printedTotalPaise)}`,
  );
}
await browser.close();
