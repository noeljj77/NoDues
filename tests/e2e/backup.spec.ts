import { expect, test } from '@playwright/test';

test('a backup file brings bills back on a new iPhone', async ({ page, browser }, testInfo) => {
  // Without a share sheet the file downloads, which the test can catch.
  const noShare = () => {
    Object.defineProperty(navigator, 'canShare', { value: undefined });
  };
  await page.addInitScript(noShare);
  await page.goto('/new/manual');
  await page.getByLabel('Name of item 1').fill('Masala dosa');
  await page.getByLabel('Price of one Masala dosa, in rupees').fill('120');
  // Leaving through the app saves the bill; loading a new address doesn't wait for that.
  await page.getByRole('link', { name: 'Bills' }).click();
  await expect(page.getByText('Waiting to be paid')).toBeVisible();

  await page.goto('/settings');
  await page.getByRole('link', { name: /Back up and restore/ }).click();
  await page.getByRole('button', { name: 'Make a backup' }).click();
  await expect(page.getByText('Ready: 1 bill')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ready.png') });
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save backup file' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^NoDues backup \d{4}-\d\d-\d\d\.zip$/);
  const file = testInfo.outputPath('backup.zip');
  await download.saveAs(file);
  await expect(page.getByText('Backup made.')).toBeVisible();

  const fresh = await browser.newContext(testInfo.project.use);
  const phone = await fresh.newPage();
  await phone.goto('/');
  await phone.getByRole('link', { name: 'Restore from a backup' }).click();
  await phone.getByLabel('Backup file', { exact: true }).setInputFiles(file);
  await expect(phone.getByText('Not on this phone')).toBeVisible();
  await phone.screenshot({ path: testInfo.outputPath('restore.png'), fullPage: true });
  await phone.getByRole('button', { name: 'Add 1 bill' }).click();
  await expect(phone.getByText('1 bill added.')).toBeVisible();
  await phone.goto('/');
  await expect(phone.getByText('₹120.00')).toBeVisible();
  await fresh.close();
});

test('the Bills tab mentions bills that have gone two weeks without a backup', async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
  await page.goto('/new/manual');
  await page.getByLabel('Name of item 1').fill('Masala dosa');
  await page.getByLabel('Price of one Masala dosa, in rupees').fill('120');
  // Leaving through the app saves the bill; loading a new address doesn't wait for that.
  await page.getByRole('link', { name: 'Bills' }).click();
  await expect(page.getByText('Waiting to be paid')).toBeVisible();
  await expect(page.getByText('1 bill isn’t backed up')).toBeHidden();

  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await page.reload();
  await expect(page.getByRole('heading', { name: '1 bill isn’t backed up' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('reminder.png') });
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('1 bill isn’t backed up')).toBeHidden();
});
