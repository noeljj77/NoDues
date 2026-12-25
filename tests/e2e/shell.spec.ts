import { expect, test } from '@playwright/test';

test.describe('app shell on iPhone', () => {
  test('opens on Bills with ways to start a bill', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Bills' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Scan a bill' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Type a bill' })).toBeVisible();
  });

  test('tab bar moves between the four tabs', async ({ page }) => {
    await page.goto('/');
    const tabs = page.getByRole('navigation', { name: 'Main' });

    for (const name of ['History', 'Friends', 'Settings', 'Bills']) {
      await tabs.getByRole('link', { name }).click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expect(tabs.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    }
  });

  test('a tab opens at the top even if the last one was scrolled', async ({ page }) => {
    await page.goto('/settings');
    await page.evaluate(() => {
      document.body.style.minHeight = '5000px';
      window.scrollTo(0, 1500);
    });
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'History' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('tabs and buttons are at least 44 points tall', async ({ page }) => {
    await page.goto('/');
    const targets = [
      ...(await page.getByRole('navigation', { name: 'Main' }).getByRole('link').all()),
      page.getByRole('link', { name: 'Scan a bill' }),
      page.getByRole('link', { name: 'Type a bill' }),
    ];
    for (const target of targets) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('a new bill screen has a back button to Bills', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Type a bill' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
    await page.getByRole('link', { name: 'Bills' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Bills' })).toBeVisible();
  });

  test('unknown pages show a way back', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to Bills' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Bills' })).toBeVisible();
  });

  test('settings promise that money and bill photos stay private', async ({ page }) => {
    await page.goto('/settings');
    const privacy = page.getByText('Bill photos are read on this phone and never uploaded');
    await expect(privacy).toContainText('never moves money');
    await expect(privacy).toContainText('never asks for your UPI PIN');
  });
});

test.describe('when a screen fails to load', () => {
  test.use({ serviceWorkers: 'block' });

  test('says the bills are safe and offers to reload', async ({ page }) => {
    await page.route(/ScanScreen-.*\.js/, (route) => route.abort());
    await page.goto('/');
    await page.getByRole('link', { name: 'Scan a bill' }).click();
    await expect(page.getByRole('heading', { name: 'This screen didn’t open' })).toBeVisible();
    await page.unroute(/ScanScreen-.*\.js/);
    // Any sooner, in the same spot, it counts as a double tap on the link and is ignored.
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Reload NoDues' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Scan a bill' })).toBeVisible();
  });
});
