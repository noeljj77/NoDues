import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const photo = (name: string) =>
  fileURLToPath(new URL(`../fixtures/photos/${name}.jpg`, import.meta.url));

// Reading runs real models in WebKit, which is slower on a CI machine than on a phone.
test.setTimeout(120_000);

async function scan(page: Page, name: string) {
  await page.getByLabel('Choose from Photos').setInputFiles(photo(name));
  await expect(page.getByRole('heading', { level: 1, name: 'What NoDues read' })).toBeVisible({
    timeout: 90_000,
  });
}

test('a tilted bill photo is straightened and read line by line', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Scan a bill' }).click();
  await expect(page.getByText('It’s never uploaded.')).toBeVisible();
  await expect(page.getByText('Your first scan downloads the bill reader')).toBeVisible();
  await scan(page, 'tilted-bill');

  const lines = page.getByRole('list').getByRole('button');
  for (const text of [
    'HOTEL SAGAR RATNA',
    'Paneer Tikka 2 220.00 440.00',
    'Gulab Jamun 2 90.00 180.00',
    'CGST 2.5% 41.25',
    'Round Off -0.50',
    'Grand Total 1732.00',
  ]) {
    await expect(lines.filter({ hasText: text })).toHaveCount(1);
  }
  await expect(page.getByRole('img', { name: 'The bill photo' })).toBeVisible();

  // The scanned bill waits on the Bills tab and opens back to what was read.
  await page.getByRole('link', { name: 'Bills' }).click();
  await page.getByRole('link', { name: /Bill on/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What NoDues read' })).toBeVisible();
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
  await expect(page.getByRole('button', { name: /Grand Total 1732\.00/ })).toBeVisible();
});

test('stopping a scan goes back to the start', async ({ page }) => {
  await page.goto('/new/scan');
  await page.getByLabel('Choose from Photos').setInputFiles(photo('clear-bill'));
  await expect(page.getByRole('heading', { level: 1, name: 'Reading the bill' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop reading' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Scan a bill' })).toBeVisible();
});
