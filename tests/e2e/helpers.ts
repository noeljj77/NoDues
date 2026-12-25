import { expect, type Locator, type Page } from '@playwright/test';

export async function addItem(page: Page, n: number, name: string, price: string, qty = 1) {
  if (n > 1) await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel(`Name of item ${String(n)}`).fill(name);
  await page.getByLabel(`Price of one ${name}, in rupees`).fill(price);
  for (let i = 1; i < qty; i++) {
    await page.getByRole('button', { name: `Increase ${name} quantity` }).click();
  }
}

export async function addCharge(page: Page, kind: string, name: string, amount: string) {
  await page.getByRole('button', { name: `Add ${kind}` }).click();
  // The new charge's amount field takes focus.
  await page.keyboard.type(amount);
  await page.getByLabel(`${kind} name`).last().fill(name);
}

export async function give(page: Page, person: string, items: string[]) {
  await page.getByRole('radio', { name: person, exact: true }).click();
  for (const item of items) {
    const row = page.getByRole('button', { name: new RegExp(`^${item},`) });
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
  }
}

export const card = (page: Page, name: string) => page.getByRole('article', { name });

/** Dosa ₹300 for Arjun, Coffee ₹200 for Bea, and ₹50 GST: they owe ₹330 and ₹220. */
export async function billForTwo(page: Page): Promise<string> {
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

/** Leaves the items screen for the pay cards the way the phone's Back does. */
export async function backToCards(page: Page) {
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Udupi' })).toBeVisible();
}

/** The middle of a control, to tap the same spot again after the screen has changed. */
export async function middleOf(control: Locator): Promise<[number, number]> {
  const box = await control.boundingBox();
  if (!box) throw new Error('not laid out');
  return [box.x + box.width / 2, box.y + box.height / 2];
}
