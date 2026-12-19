import { expect, test, type Browser, type Page } from '@playwright/test';

const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:56324';

/** The newest sign-in code the local Supabase emailed to `email`. */
async function codeFor(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const { messages } = (await res.json()) as {
      messages: { Snippet: string; Created: string }[];
    };
    const fresh = messages.find((m) => Date.parse(m.Created) >= after - 1000);
    const code = fresh && /\b\d{6}\b/.exec(fresh.Snippet)?.[0];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No sign-in code arrived for ${email}`);
}

/** Opens a fresh iPhone and signs it in with an emailed code. */
async function signedInPhone(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ...test.info().project.use });
  const page = await context.newPage();
  await page.goto('/settings');
  await page.getByRole('link', { name: /Sync across devices/ }).click();
  await page.getByLabel('Email').fill(email);
  const sentAt = Date.now();
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByLabel('Code').fill(await codeFor(email, sentAt));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Signed in' })).toBeVisible();
  await expect(page.getByRole('status').first()).toContainText('Up to date');
  return page;
}

test('a bill made offline syncs when back online and shows on another iPhone', async ({
  browser,
}) => {
  const email = `e2e-${String(Date.now())}@example.test`;
  const first = await signedInPhone(browser, email);

  // Start a bill, then lose the connection and fill it in.
  await first.goto('/new/manual');
  await expect(first.getByLabel('Restaurant')).toBeVisible();
  await first.context().setOffline(true);
  await first.getByLabel('Restaurant').fill('Offline Dhaba');
  await first.getByLabel('Name of item 1').fill('Veg Thali');
  await first.getByLabel('Price of one Veg Thali, in rupees').fill('180');
  await first.getByRole('link', { name: 'Bills' }).click();
  await expect(first.getByText('Offline Dhaba')).toBeVisible();

  await first.getByRole('link', { name: 'Settings' }).click();
  await first.getByRole('link', { name: /Sync across devices/ }).click();
  await expect(first.getByRole('status').first()).toContainText('waiting for a connection');

  // Back online: the waiting changes go up on their own.
  await first.context().setOffline(false);
  await expect(first.getByRole('status').first()).toContainText('Up to date', {
    timeout: 15_000,
  });

  // Another iPhone signed in to the same account gets the bill.
  const second = await signedInPhone(browser, email);
  await second.goto('/');
  await expect(second.getByText('Offline Dhaba')).toBeVisible();
  await expect(second.getByText('₹180.00')).toBeVisible();
});

test('signing out leaves the bills in the account and takes them off the iPhone', async ({
  browser,
}) => {
  const email = `e2e-out-${String(Date.now())}@example.test`;
  const page = await signedInPhone(browser, email);
  await page.goto('/new/manual');
  await page.getByLabel('Restaurant').fill('Chai Point');
  await page.getByLabel('Name of item 1').fill('Masala Chai');
  await page.getByLabel('Price of one Masala Chai, in rupees').fill('40');
  await page.getByRole('link', { name: 'Bills' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: /Sync across devices/ }).click();
  await expect(page.getByRole('status').first()).toContainText('Up to date');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign out and remove from iPhone' }).click();
  await expect(page.getByRole('button', { name: 'Email me a sign-in code' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('Chai Point')).toHaveCount(0);

  const again = await signedInPhone(browser, email);
  await again.goto('/');
  await expect(again.getByText('Chai Point')).toBeVisible();
});
