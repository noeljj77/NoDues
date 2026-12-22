import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const photo = (name: string) =>
  fileURLToPath(new URL(`../fixtures/photos/${name}.jpg`, import.meta.url));

// Reading runs real models in WebKit, which is slower on a CI machine than on a phone.
test.setTimeout(120_000);

async function scan(page: Page, name: string) {
  await page.getByLabel('Choose from Photos').setInputFiles(photo(name));
  await expect(page.getByRole('heading', { level: 1, name: 'Check the bill' })).toBeVisible({
    timeout: 90_000,
  });
}

const items = [
  ['Paneer Tikka', '220.00'],
  ['Butter Naan', '60.00'],
  ['Dal Makhani', '280.00'],
  ['Jeera Rice', '150.00'],
  ['Masala Chaas', '70.00'],
  ['Gulab Jamun', '90.00'],
] as const;

test('a scanned bill is checked, fixed, split and paid', async ({ page }) => {
  await page.goto('/settings');
  await page.getByLabel('Name').fill('Noel');
  await page.getByLabel('UPI ID').fill('noel@okaxis');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  await page.getByRole('link', { name: 'Bills' }).click();
  await page.getByRole('link', { name: 'Scan a bill' }).click();
  await expect(page.getByText('It’s never uploaded.')).toBeVisible();
  await expect(page.getByText('Your first scan downloads the bill reader')).toBeVisible();
  await scan(page, 'tilted-bill');

  // What was read: the straightened photo, the items, charges and the printed total.
  await expect(page.getByRole('button', { name: 'Open the bill photo full screen' })).toBeVisible();
  await expect(page.getByLabel('Restaurant')).toHaveValue('Hotel Sagar Ratna');
  await expect(page.getByLabel('Printed total')).toHaveValue('1732.00');
  for (const [i, [name, price]] of items.entries()) {
    await expect(page.getByLabel(`Name of item ${String(i + 1)}`)).toHaveValue(name);
    await expect(page.getByLabel(`Price of one ${name}, in rupees`)).toHaveValue(price);
  }
  await expect(page.getByLabel('CGST 2.5% amount, in rupees')).toHaveValue('41.25');
  await expect(page.getByLabel('Round Off amount, in rupees')).toHaveValue('0.50');
  await expect(page.getByText('Lines add up to the printed total')).toBeVisible();

  // A wrong price shows the gap to the printed total; putting it right clears it.
  const dal = page.getByLabel('Price of one Dal Makhani, in rupees');
  await dal.fill('290');
  await expect(page.getByText('₹10.00 over the printed total')).toBeVisible();
  await dal.fill('280');
  await expect(page.getByText('Lines add up to the printed total')).toBeVisible();

  // Deleting a line can be undone.
  await page.getByRole('button', { name: 'Options for Gulab Jamun' }).click();
  await page
    .getByRole('dialog', { name: 'Gulab Jamun' })
    .getByRole('button', { name: 'Delete line' })
    .click();
  await expect(page.getByLabel('Price of one Gulab Jamun, in rupees')).toHaveCount(0);
  await expect(page.getByText('₹180.00 short of the printed total')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Price of one Gulab Jamun, in rupees')).toHaveValue('90.00');
  await expect(page.getByText('Lines add up to the printed total')).toBeVisible();

  // The full-screen photo opens and closes.
  await page.getByRole('button', { name: 'Open the bill photo full screen' }).click();
  const viewer = page.getByRole('dialog', { name: 'Bill photo' });
  await viewer.getByRole('button', { name: 'Zoom in' }).click();
  await viewer.getByRole('button', { name: 'Done' }).click();
  await expect(viewer).toBeHidden();

  await page.getByRole('button', { name: 'Add people' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Who’s splitting' })).toBeVisible();
  const friends = ['Bea', 'Chetan', 'Meera'];
  for (const name of [...friends, 'Dev']) {
    await page.getByLabel('Friend’s name').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText(name);
  }
  // Removing someone by mistake can be undone; removing them for real sticks.
  await page.getByRole('button', { name: 'Remove Meera' }).click();
  await expect(page.getByRole('list', { name: 'People on this bill' })).not.toContainText('Meera');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('list', { name: 'People on this bill' })).toContainText('Meera');
  await page.getByRole('button', { name: 'Remove Dev' }).click();
  await expect(page.getByRole('list', { name: 'People on this bill' })).not.toContainText('Dev');
  await page.getByRole('button', { name: 'Assign items' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Who had what' })).toBeVisible();
  await page.getByRole('radio', { name: 'Everyone', exact: true }).click();
  for (const [name] of items) {
    const row = page.getByRole('button', { name: new RegExp(`^${name},`) });
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
  }
  await page.getByRole('button', { name: 'See amounts' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Hotel Sagar Ratna' })).toBeVisible();
  await expect(page.getByText('Shares add up to')).toContainText('₹1,732.00');
  for (const name of friends) {
    await expect(page.getByRole('article', { name })).toContainText('₹433.00');
  }
  await expect(page.getByRole('article', { name: 'Your share' })).toContainText('₹433.00');

  // Tick everyone off as they pay; the bill then moves to History.
  await expect(page.getByText('0 of 3')).toBeVisible();
  for (const name of friends) {
    await page.getByRole('button', { name: `Mark ${name} as paid` }).click();
    await expect(page.getByRole('article', { name })).toContainText('Paid');
  }
  await expect(page.getByText('Everyone has paid you back.')).toBeVisible();
  await page.getByRole('link', { name: 'History' }).first().click();

  await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
  await page.getByLabel('Search past bills').fill('chetan');
  await page.getByRole('link', { name: /Hotel Sagar Ratna/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Hotel Sagar Ratna' })).toBeVisible();
  await expect(page.getByText('Everyone has paid you back.')).toBeVisible();

  // Bills tab no longer lists it.
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Hotel Sagar Ratna/ })).toHaveCount(0);
});

test('scanning works offline after the first scan', async ({ page, context }) => {
  await page.goto('/new/scan');
  await scan(page, 'clear-bill');
  // Let the service worker take control so the app itself loads offline.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.goto('/new/scan');
  await expect(page.getByText('Your first scan downloads the bill reader')).toHaveCount(0);
  await scan(page, 'tilted-bill');
  await expect(page.getByLabel('Printed total')).toHaveValue('1732.00');
  await expect(page.getByText('Lines add up to the printed total')).toBeVisible();
});

test('stopping a scan goes back to the start', async ({ page }) => {
  await page.goto('/new/scan');
  await page.getByLabel('Choose from Photos').setInputFiles(photo('clear-bill'));
  await expect(page.getByRole('heading', { level: 1, name: 'Reading the bill' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop reading' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Scan a bill' })).toBeVisible();
});

test('a sideways photo can be turned upright and cropped before reading', async ({ page }) => {
  await page.goto('/new/scan');
  const upright = readFileSync(photo('clear-bill')).toString('base64');
  const sideways = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const canvas = document.createElement('canvas');
    canvas.width = image.height;
    canvas.height = image.width;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.translate(0, image.width);
    context.rotate(-Math.PI / 2);
    context.drawImage(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.95).split(',')[1] ?? '';
  }, upright);
  await page.getByLabel('Choose from Photos').setInputFiles({
    name: 'sideways.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(sideways, 'base64'),
  });
  await page.getByRole('button', { name: 'Rotate or crop' }).click();
  await page.getByRole('button', { name: 'Rotate' }).click();

  const corner = page.getByRole('button', { name: 'Move the top left corner' });
  await expect(corner).toBeVisible();
  const before = await corner.boundingBox();
  await corner.press('ArrowRight');
  await expect
    .poll(async () => (await corner.boundingBox())?.x ?? 0)
    .toBeGreaterThan(before?.x ?? Infinity);

  await page.getByRole('button', { name: 'Read bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check the bill' })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText('Lines add up to the printed total')).toBeVisible();
});
