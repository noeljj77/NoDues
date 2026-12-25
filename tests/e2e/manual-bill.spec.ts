import { expect, test, type Locator, type Page } from '@playwright/test';
import jsQR from 'jsqr';

/** Draws a QR SVG's path into pixels and decodes it, as a phone camera would. */
function decodeQrSvg(svg: string): string | null {
  const viewBox = /viewBox="0 0 (\d+) \d+"/.exec(svg);
  const d = /<path fill="#000" d="([^"]*)"/.exec(svg);
  if (!viewBox?.[1] || d?.[1] === undefined) return null;
  const scale = 4;
  const width = Number(viewBox[1]) * scale;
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

async function addItem(page: Page, n: number, name: string, price: string, qty = 1) {
  if (n > 1) await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel(`Name of item ${String(n)}`).fill(name);
  await page.getByLabel(`Price of one ${name}, in rupees`).fill(price);
  for (let i = 1; i < qty; i++) {
    await page.getByRole('button', { name: `Increase ${name} quantity` }).click();
  }
}

async function addCharge(page: Page, kind: string, name: string, amount: string) {
  await page.getByRole('button', { name: `Add ${kind}` }).click();
  // The new charge's amount field takes focus.
  await page.keyboard.type(amount);
  await page.getByLabel(`${kind} name`).last().fill(name);
}

async function give(page: Page, person: string, items: string[]) {
  await page.getByRole('radio', { name: person, exact: true }).click();
  for (const item of items) {
    const row = page.getByRole('button', { name: new RegExp(`^${item},`) });
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
  }
}

test('a typed 6-item bill for 4 people produces correct pay cards', async ({ page }) => {
  await page.goto('/settings');
  await page.getByLabel('Name').fill('Noel');
  await page.getByLabel('UPI ID').fill('noel@okaxis');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  // Items
  await page.getByRole('link', { name: 'Bills' }).click();
  await page.getByRole('link', { name: 'Type a bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
  await page.getByLabel('Restaurant').fill('Truffles');
  await addItem(page, 1, 'Classic Burger', '320');
  await addItem(page, 2, 'Peri Peri Fries', '180', 2);
  await addItem(page, 3, 'Oreo Shake', '180', 3);
  await addItem(page, 4, 'Alfredo Pasta', '410');
  await addItem(page, 5, 'Caesar Salad', '275');
  await addItem(page, 6, 'Brownie Sundae', '220');
  await addCharge(page, 'Tax', 'CGST 2.5%', '53.13');
  await addCharge(page, 'Tax', 'SGST 2.5%', '53.13');
  await addCharge(page, 'Service charge', 'Service charge', '106.25');
  await addCharge(page, 'Round-off', 'Round off', '0.51');
  await page.getByRole('button', { name: 'Round-off adds. Make it subtract' }).click();
  await expect(page.getByLabel('Bill total')).toHaveText('₹2,337.00');
  await page.getByRole('button', { name: 'Add people' }).click();

  // People
  await expect(page.getByRole('heading', { level: 1, name: 'Who’s splitting' })).toBeVisible();
  for (const name of ['Asha', 'Ravi', 'Zoya']) {
    await page.getByLabel('Friend’s name').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText(name);
  }
  await page.getByRole('button', { name: 'Assign items' }).click();

  // Who had what
  await expect(page.getByRole('heading', { level: 1, name: 'Who had what' })).toBeVisible();
  await give(page, 'Everyone', ['Brownie Sundae']);
  await give(page, 'You', ['Classic Burger', 'Peri Peri Fries']);
  await give(page, 'Ravi', ['Peri Peri Fries', 'Alfredo Pasta']);
  await give(page, 'Zoya', ['Caesar Salad']);
  await expect(page.getByRole('button', { name: '1 item left to assign' })).toBeVisible();

  await page.getByRole('button', { name: 'Set shares for Oreo Shake' }).click();
  const sheet = page.getByRole('dialog', { name: 'Oreo Shake' });
  await sheet.getByRole('button', { name: 'Increase Asha’s shares of Oreo Shake' }).click();
  await sheet.getByRole('button', { name: 'Increase Asha’s shares of Oreo Shake' }).click();
  await sheet.getByRole('button', { name: 'Increase Zoya’s shares of Oreo Shake' }).click();
  await expect(sheet).toContainText('₹360.00');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'See amounts' }).click();

  // Pay cards
  await expect(page.getByRole('heading', { level: 1, name: 'Truffles' })).toBeVisible();
  await expect(page.getByText('Shares add up to')).toContainText('₹2,337.00');
  const cards = page.getByRole('list', { name: 'What everyone owes' }).getByRole('article');
  await expect(cards).toHaveCount(4);
  const expected = [
    ['Ravi', '₹709.35'],
    ['Your share', '₹610.37'],
    ['Zoya', '₹560.88'],
    ['Asha', '₹456.40'],
  ] as const;
  for (const [i, [name, amount]] of expected.entries()) {
    await expect(cards.nth(i).getByRole('heading')).toHaveText(name);
    await expect(cards.nth(i)).toContainText(amount);
  }

  const yours = page.getByRole('article', { name: 'Your share' });
  await expect(yours.getByRole('img')).toHaveCount(0);

  const ravi = page.getByRole('article', { name: 'Ravi' });
  const href = await ravi.getByRole('link', { name: 'Pay with UPI' }).getAttribute('href');
  expect(href).toMatch(
    /^upi:\/\/pay\?pa=noel@okaxis&pn=Noel&am=709\.35&cu=INR&tn=NoDues%3A%20Truffles%20/,
  );

  const qr = ravi.getByRole('img', { name: 'UPI QR code for Ravi to pay ₹709.35' });
  const svg = await qr.evaluate((el) => el.outerHTML);
  expect(decodeQrSvg(svg)).toBe(href);

  const whatsapp = await ravi.getByRole('link', { name: /WhatsApp/ }).getAttribute('href');
  const message = decodeURIComponent(whatsapp?.replace('https://wa.me/?text=', '') ?? '');
  expect(message).toContain('Hi Ravi, here’s your share of the bill at Truffles');
  expect(message).toContain('• Alfredo Pasta: ₹410.00');
  expect(message).toContain('Your share: ₹709.35');
  expect(message).toContain('Pay Noel on UPI: noel@okaxis');

  // The bill waits on the Bills tab.
  await page.getByRole('link', { name: 'Bills' }).click();
  await expect(page.getByRole('link', { name: /Truffles/ })).toContainText('₹2,337.00');
});

test('results stay blocked until every item is assigned', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Masala Dosa', '120');
  await addItem(page, 2, 'Filter Coffee', '40');
  await page.getByRole('button', { name: 'Add people' }).click();
  await page.getByRole('button', { name: 'Assign items' }).click();
  await expect(page.getByRole('alert')).toHaveText('Add at least one friend to split with.');
  await page.getByLabel('Friend’s name').fill('Kiran');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText('Kiran');
  await page.getByRole('button', { name: 'Assign items' }).click();

  await give(page, 'Kiran', ['Masala Dosa']);
  await page.getByRole('button', { name: '1 item left to assign' }).click();
  await expect(page.getByRole('alert')).toHaveText('Give every item to someone first.');
  await expect(page).toHaveURL(/\/assign$/);
});

test('the items screen explains what to fix', async ({ page }) => {
  await page.goto('/new/manual');
  await page.getByLabel('Name of item 1').fill('Chai');
  await page.getByLabel('Price of one Chai, in rupees').fill('12.345');
  await page.getByRole('button', { name: 'Add people' }).click();
  await expect(page.getByRole('alert')).toHaveText('Check the prices marked in red.');
  await expect(page.getByLabel('Price of one Chai, in rupees')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(page).toHaveURL(/\/lines$/);
});

test('holding an item opens its shares sheet, which stays open', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Butter Naan', '60', 3);
  await page.getByRole('button', { name: 'Add people' }).click();
  await page.getByLabel('Friend’s name').fill('Meera');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText('Meera');
  await page.getByRole('button', { name: 'Assign items' }).click();

  const row = page.getByRole('button', { name: /^Butter Naan,/ });
  const box = await row.boundingBox();
  if (!box) throw new Error('item row not laid out');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();

  const sheet = page.getByRole('dialog', { name: 'Butter Naan' });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(300);
  await expect(sheet).toBeVisible();
  await expect(row).toHaveAttribute('aria-pressed', 'false');
});

test('a bill left empty does not stay on the Bills tab', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Type a bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
  await page.getByRole('link', { name: 'Bills' }).click();
  await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
});

test('leaving with a price missing keeps every line', async ({ page }) => {
  await page.goto('/new/manual');
  await page.getByLabel('Name of item 1').fill('Naan');
  await addItem(page, 2, 'Dal Makhani', '260');
  await page.getByRole('link', { name: 'Bills' }).click();
  await page.getByRole('link', { name: /Not finished/ }).click();
  await expect(page.getByLabel('Name of item 1')).toHaveValue('Naan');
  await expect(page.getByLabel('Price of one Dal Makhani, in rupees')).toHaveValue('260.00');
});

test('adding someone to a settled bill opens it again', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Pizza', '300');
  await page.getByRole('button', { name: 'Add people' }).click();
  const addFriend = async (name: string) => {
    await page.getByLabel('Friend’s name').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText(name);
    await page.getByRole('button', { name: 'Assign items' }).click();
  };
  await addFriend('Asha');
  await give(page, 'Everyone', ['Pizza']);
  await page.getByRole('button', { name: 'See amounts' }).click();
  await page.getByRole('button', { name: 'Mark Asha as paid' }).click();
  await expect(page.getByText('Everyone has paid you back.')).toBeVisible();

  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Add people' }).click();
  await addFriend('Zoya');
  await give(page, 'Zoya', ['Pizza']);
  await page.getByRole('button', { name: 'See amounts' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Asha' })).toContainText(
    '₹50.00 more than their share.',
  );
});

test('an unfinished bill can be deleted, and brought back', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Chai', '20');
  await page.getByRole('button', { name: 'Delete bill' }).click();
  await expect(page.getByText('No bills yet')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('link', { name: /Not finished/ }).click();
  await expect(page.getByLabel('Name of item 1')).toHaveValue('Chai');
});

test('the QR code can be sent as a picture', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files, text } = {}) => {
      const image = await createImageBitmap(files?.[0] as File);
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      Object.assign(window, {
        shared: { text, width: image.width, height: image.height, data: Array.from(data) },
      });
    };
  });
  await page.goto('/settings');
  await page.getByLabel('Name').fill('Noel');
  await page.getByLabel('UPI ID').fill('noel@okaxis');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await page.goto('/new/manual');
  await addItem(page, 1, 'Pizza', '300');
  await page.getByRole('button', { name: 'Add people' }).click();
  await page.getByLabel('Friend’s name').fill('Asha');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText('Asha');
  await page.getByRole('button', { name: 'Assign items' }).click();
  await give(page, 'Asha', ['Pizza']);
  await page.getByRole('button', { name: 'See amounts' }).click();
  await page.getByRole('button', { name: 'Share QR code with Asha' }).click();
  interface Shared {
    text: string;
    width: number;
    height: number;
    data: number[];
  }
  const handle = await page.waitForFunction(
    () => (window as unknown as { shared?: Shared }).shared,
  );
  const shared = (await handle.jsonValue()) as Shared;
  expect(jsQR(new Uint8ClampedArray(shared.data), shared.width, shared.height)?.data).toContain(
    'pa=noel@okaxis&pn=Noel&am=300.00',
  );
  expect(shared.text).toContain('₹300.00');
});

/** Dosa ₹300 for Arjun, Coffee ₹200 for Bea, and ₹50 GST: they owe ₹330 and ₹220. */
async function billForTwo(page: Page): Promise<string> {
  await page.goto('/settings');
  await page.getByLabel('Name').fill('Noel');
  await page.getByLabel('UPI ID').fill('noel@okaxis');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await page.goto('/new/manual');
  await page.getByLabel('Restaurant').fill('Udupi');
  await addItem(page, 1, 'Dosa', '300');
  await addItem(page, 2, 'Coffee', '200');
  await addCharge(page, 'Tax', 'GST', '50');
  await page.getByRole('button', { name: 'Add people' }).click();
  for (const name of ['Arjun', 'Bea']) {
    await page.getByLabel('Friend’s name').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText(name);
  }
  await page.getByRole('button', { name: 'Assign items' }).click();
  await give(page, 'Arjun', ['Dosa']);
  await give(page, 'Bea', ['Coffee']);
  await page.getByRole('button', { name: 'See amounts' }).click();
  await expect(card(page, 'Arjun')).toContainText('₹330.00');
  await expect(card(page, 'Bea')).toContainText('₹220.00');
  return new URL(page.url()).pathname;
}

const card = (page: Page, name: string) => page.getByRole('article', { name });

/** Leaves the items screen for the pay cards the way the phone's Back does. */
async function backToCards(page: Page) {
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Udupi' })).toBeVisible();
}

test('taking back a top-up keeps what was paid before it', async ({ page }) => {
  await billForTwo(page);
  await page.getByRole('button', { name: 'Mark Arjun as paid' }).click();
  await expect(page.getByRole('button', { name: 'Mark Arjun as not paid' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Price of one Dosa, in rupees').fill('400');
  await backToCards(page);
  const arjun = card(page, 'Arjun');
  await expect(arjun).toContainText('₹103.33 left to pay.');

  await page.getByRole('button', { name: 'Mark Arjun as paid' }).click();
  await expect(arjun).not.toContainText('left to pay');
  await page.getByRole('button', { name: 'Mark Arjun as not paid' }).click();
  await expect(arjun).toContainText('₹103.33 left to pay.');
  await expect(arjun.getByRole('link', { name: 'Pay with UPI' })).toHaveAttribute(
    'href',
    /&am=103\.33&/,
  );
});

test('a friend who paid and then had nothing is shown as owed their money back', async ({
  page,
}) => {
  await billForTwo(page);
  await page.getByRole('button', { name: 'Mark Bea as paid' }).click();
  await expect(page.getByRole('button', { name: 'Mark Bea as not paid' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Options for Coffee' }).click();
  await page.getByRole('button', { name: 'Delete line' }).click();
  await backToCards(page);
  const bea = card(page, 'Bea');
  await expect(bea).toContainText('Paid ₹220.00 before the bill changed.');
  await expect(bea).toContainText('₹220.00 more than their share.');
  await expect(bea).not.toContainText('Nothing to pay');

  // Once the money is given back, there is nothing left to show.
  await page.getByRole('button', { name: 'Mark Bea as not paid' }).click();
  await expect(bea).toContainText('Nothing to pay.');
});

test('a friend who paid, was taken off and is added again has still paid', async ({ page }) => {
  const bill = await billForTwo(page);
  await page.getByRole('button', { name: 'Mark Arjun as paid' }).click();
  await expect(page.getByRole('button', { name: 'Mark Arjun as not paid' })).toBeVisible();
  await page.goto(`${bill}/people`);
  await page.getByRole('button', { name: 'Remove Arjun' }).click();
  await expect(page.getByText('Removed Arjun, who paid ₹330.00')).toBeVisible();
  await page.getByLabel('Friend’s name').fill('Arjun');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText('Arjun');
  await page.getByRole('button', { name: 'Assign items' }).click();
  await give(page, 'Arjun', ['Dosa']);
  await page.getByRole('button', { name: 'See amounts' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await expect(card(page, 'Arjun').getByRole('img', { name: /UPI QR code/ })).toHaveCount(0);
});

test('an amount that is cleared or mistyped never leaves the old one on the QR codes', async ({
  page,
}) => {
  await billForTwo(page);
  const unfinished = page.getByRole('heading', { name: 'This bill has a line to finish' });
  const edits = [
    ['GST amount, in rupees', ''],
    ['Price of one Dosa, in rupees', '300.505'],
  ] as const;
  for (const [field, typed] of edits) {
    await page.getByRole('link', { name: 'Edit' }).click();
    const was = await page.getByLabel(field).inputValue();
    await page.getByLabel(field).fill(typed);
    await backToCards(page);
    await expect(unfinished).toBeVisible();
    await expect(page.getByRole('img', { name: /UPI QR code/ })).toHaveCount(0);
    await page.reload();
    await expect(unfinished).toBeVisible();

    await page.getByRole('link', { name: 'Check the items' }).click();
    await page.getByLabel(field).fill(was);
    await backToCards(page);
    await expect(card(page, 'Arjun')).toContainText('₹330.00');
  }

  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('GST amount, in rupees').fill('');
  await expect(page.getByLabel('Bill total')).toHaveText('₹500.00');
  await page.getByRole('link', { name: 'Bills' }).click();
  await expect(page.getByRole('link', { name: /Udupi/ })).toContainText('Not finished');
  await expect(page.getByRole('link', { name: /Udupi/ })).toContainText('₹500.00');
});

test('a bill where nobody owes anything goes to History', async ({ page }) => {
  await page.goto('/new/manual');
  await page.getByLabel('Restaurant').fill('Udupi');
  await addItem(page, 1, 'Tea', '150');
  await page.getByRole('button', { name: 'Add people' }).click();
  await page.getByLabel('Friend’s name').fill('Asha');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText('Asha');
  await page.getByRole('button', { name: 'Assign items' }).click();
  await give(page, 'You', ['Tea']);
  await page.getByRole('button', { name: 'See amounts' }).click();
  await expect(page.getByText('Nobody owes you anything.')).toBeVisible();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('link', { name: /Udupi/ })).toBeVisible();
  await page.getByRole('link', { name: 'Bills' }).click();
  await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
});

test('undoing a deleted item brings back who had it', async ({ page }) => {
  await billForTwo(page);
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Options for Coffee' }).click();
  await page.getByRole('button', { name: 'Delete line' }).click();
  // Long enough for the delete to be saved.
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Name of item 2')).toHaveValue('Coffee');
  await backToCards(page);
  await expect(card(page, 'Arjun')).toContainText('₹330.00');
  await expect(card(page, 'Bea')).toContainText('₹220.00');
});

test('joining two friends’ dishes asks who had it, and can be undone', async ({ page }) => {
  await billForTwo(page);
  const join = async () => {
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Options for Dosa' }).click();
    await page.getByRole('button', { name: /^Join with the next/ }).click();
    await expect(page.getByLabel('Name of item 1')).toHaveValue('Dosa Coffee');
    await expect(page.getByText('Joined. Now choose who had it')).toBeVisible();
    await page.waitForTimeout(1000);
  };
  await join();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Name of item 2')).toHaveValue('Coffee');
  await backToCards(page);
  await expect(card(page, 'Arjun')).toContainText('₹330.00');
  await expect(card(page, 'Bea')).toContainText('₹220.00');

  await join();
  await backToCards(page);
  await expect(page.getByRole('heading', { name: /aren’t assigned yet/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /UPI QR code/ })).toHaveCount(0);
});

test('joining with a price that can’t be read keeps it to be fixed', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Paneer', '100');
  await addItem(page, 2, 'Tikka', '250.505');
  await page.getByRole('button', { name: 'Options for Paneer' }).click();
  await page.getByRole('button', { name: /^Join with the next/ }).click();
  const price = page.getByLabel('Price of one Paneer Tikka, in rupees');
  await expect(price).toHaveValue('100 + 250.505');
  await expect(price).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Add people' }).click();
  await expect(page.getByRole('alert')).toHaveText('Check the prices marked in red.');
});

/** The middle of a control, to tap the same spot again after the screen has changed. */
async function middleOf(control: Locator): Promise<[number, number]> {
  const box = await control.boundingBox();
  if (!box) throw new Error('not laid out');
  return [box.x + box.width / 2, box.y + box.height / 2];
}

test('double-tapping Remove takes off one person', async ({ page }) => {
  const bill = await billForTwo(page);
  await page.goto(`${bill}/people`);
  const removeArjun = page.getByRole('button', { name: 'Remove Arjun' });
  const spot = await middleOf(removeArjun);
  // Tap again as soon as Bea's row has moved up under the finger.
  await page.evaluate(() => {
    const row = document.querySelector('[aria-label="Remove Arjun"]');
    const list = row?.closest('ul');
    if (!list) throw new Error('no list');
    new MutationObserver(() => {
      if (!row?.isConnected) document.title = 'moved';
    }).observe(list, { childList: true });
    document.addEventListener('click', (e) => (window.name += `${String(e.timeStamp)} `), true);
  });
  await page.mouse.click(...spot);
  await page.waitForFunction(() => document.title === 'moved', undefined, { polling: 5 });
  await page.mouse.click(...spot);
  const [first = 0, second = 0] = (await page.evaluate(() => window.name)).split(' ').map(Number);
  test.skip(second - first >= 500, 'too slow here to count as a double tap');

  const people = page.getByRole('list', { name: 'People on this bill' });
  await expect(people).not.toContainText('Arjun');
  await page.waitForTimeout(500);
  await expect(people).toContainText('Bea');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(people).toContainText('Arjun');
  await page.goto(bill);
  await expect(card(page, 'Arjun')).toContainText('₹330.00');
  await expect(card(page, 'Bea')).toContainText('₹220.00');
});

test('double-tapping Delete line stays on the items, with Undo', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Dosa', '300');
  await addItem(page, 2, 'Coffee', '200');
  await page.getByRole('button', { name: 'Options for Coffee' }).click();
  // Once the sheet has finished sliding up.
  await page.waitForTimeout(600);
  const spot = await middleOf(page.getByRole('button', { name: 'Delete line' }));
  await page.mouse.click(...spot);
  await page.mouse.click(...spot, { delay: 60 });
  await expect(page.getByText('Deleted “Coffee”')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/lines$/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Name of item 2')).toHaveValue('Coffee');
});

test('Done saves a friend’s details, or says what to fix', async ({ page }) => {
  await billForTwo(page);
  await page.goto('/friends');
  const edit = async (friend: string) => {
    await page.getByRole('button', { name: `Edit ${friend}` }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  };
  const sheet = page.getByRole('dialog');
  const done = sheet.getByRole('button', { name: 'Done' });

  await edit('Arjun');
  await sheet.getByLabel('Name').fill('Arjun Rao');
  await sheet.getByLabel('UPI ID').fill('arjun');
  await done.click();
  await expect(sheet.getByLabel('UPI ID')).toHaveAttribute('aria-invalid', 'true');
  await sheet.getByLabel('UPI ID').fill('arjun@okaxis');
  await done.click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Edit Arjun Rao' })).toContainText('arjun@okaxis');

  // Tapping outside is the same as Done, and Escape cancels.
  await edit('Bea');
  await sheet.getByLabel('Name').fill('Bea Paul');
  await page.mouse.click(180, 40);
  await expect(page.getByRole('button', { name: 'Edit Bea Paul' })).toBeVisible();
  await edit('Bea Paul');
  await sheet.getByLabel('Name').fill('Somebody');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Edit Bea Paul' })).toBeVisible();
});

test('two tabs on one bill keep each other’s changes', async ({ page, context }) => {
  await billForTwo(page);
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByLabel('Price of one Coffee, in rupees')).toHaveValue('200.00');
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel('Price of one Coffee, in rupees').fill('280');
  await other.waitForTimeout(1000);

  await page.bringToFront();
  await page.getByLabel('Restaurant').fill('Udupi Cafe');
  await expect(page.getByLabel('Price of one Coffee, in rupees')).toHaveValue('280.00');
  await expect(page.getByLabel('Bill total')).toHaveText('₹630.00');
  await page.goBack();
  await expect(page.getByText('Shares add up to')).toContainText('₹630.00');
  await expect(page.getByRole('heading', { level: 1, name: 'Udupi Cafe' })).toBeVisible();
});

test('moving on quickly through the screens works', async ({ page }) => {
  await page.goto('/new/manual');
  await addItem(page, 1, 'Dosa', '300');
  const spot = await middleOf(page.getByRole('button', { name: 'Add people' }));
  await page.mouse.click(...spot);
  // The next screen's main button is in the same place.
  await page.waitForFunction(
    () => document.querySelector('footer')?.textContent.includes('Assign items'),
    undefined,
    { polling: 5 },
  );
  await page.mouse.click(...spot);
  await expect(page.getByRole('alert')).toHaveText('Add at least one friend to split with.');
});
