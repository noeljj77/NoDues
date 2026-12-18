import { expect, test } from '@playwright/test';

interface ManifestIcon {
  src: string;
  sizes: string;
  purpose?: string;
}

interface Manifest {
  name: string;
  display: string;
  start_url: string;
  icons: ManifestIcon[];
}

test.describe('installable on the Home Screen', () => {
  test('has a standalone web app manifest with full icon set', async ({ page, request }) => {
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBeTruthy();

    const manifest = (await (await request.get(href ?? '')).json()) as Manifest;
    expect(manifest.name).toBe('NoDues');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);

    for (const icon of manifest.icons) {
      const res = await request.get(`/${icon.src}`);
      expect(res.ok(), icon.src).toBe(true);
    }
  });

  test('has the iPhone home screen tags', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
      'content',
      'yes',
    );
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /viewport-fit=cover/,
    );
    const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect((await request.get(touchIcon ?? '')).ok()).toBe(true);
  });

  test('ships a service worker for offline use', async ({ request }) => {
    const res = await request.get('/sw.js');
    expect(res.ok()).toBe(true);
    expect(await res.text()).toContain('index.html');
  });
});
