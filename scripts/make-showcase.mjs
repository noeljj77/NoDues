// Makes the README's screenshots and demo in docs/images by using the real app with a made-up bill.
// Run: npm run build && npx vite preview, then in another terminal: node scripts/make-showcase.mjs
// Needs ffmpeg for the demo.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, webkit } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:4173';
const outDir = fileURLToPath(new URL('../docs/images/', import.meta.url));
const photo = fileURLToPath(new URL('../tests/fixtures/photos/tilted-bill.jpg', import.meta.url));
mkdirSync(outDir, { recursive: true });

/** Who had what. The UPI ID can't exist, so nobody can pay it by scanning the picture. */
const upiId = 'asha@example';
const friends = ['Bea', 'Chetan', 'Meera'];
const had = {
  Bea: ['Paneer Tikka', 'Butter Naan', 'Masala Chaas'],
  Chetan: ['Butter Naan', 'Dal Makhani', 'Jeera Rice', 'Gulab Jamun'],
  Meera: ['Paneer Tikka', 'Jeera Rice', 'Masala Chaas'],
  You: ['Butter Naan', 'Dal Makhani', 'Masala Chaas', 'Gulab Jamun'],
};

const browser = await webkit.launch();

async function tour(colorScheme, frames) {
  const context = await browser.newContext({
    ...devices['iPhone 15'],
    viewport: { width: 390, height: 780 },
    deviceScaleFactor: 2,
    colorScheme,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const settle = () => page.waitForTimeout(250);
  const still = async (name) => {
    await settle();
    await page.screenshot({ path: join(outDir, `${name}-${colorScheme}.png`) });
  };
  /** One frame of the demo, shown for `seconds`. */
  const frame = async (seconds) => {
    if (!frames) return;
    await settle();
    const file = join(frames.dir, `${String(frames.list.length).padStart(3, '0')}.png`);
    await page.screenshot({ path: file });
    frames.list.push({ file, seconds });
  };
  /** Shows where the finger goes, then taps. */
  const tap = async (target, seconds = 0.45) => {
    if (frames) {
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      if (box) {
        await page.evaluate(
          ([x, y]) => {
            const dot = document.createElement('div');
            dot.id = 'finger';
            dot.style.cssText = `position:fixed;left:${x - 20}px;top:${y - 20}px;width:40px;height:40px;border-radius:50%;background:rgb(120 120 128/.45);border:2px solid rgb(255 255 255/.8);z-index:9999;pointer-events:none`;
            document.body.append(dot);
          },
          [box.x + box.width / 2, box.y + box.height / 2],
        );
        await frame(seconds);
        await page.evaluate(() => document.getElementById('finger')?.remove());
      }
    }
    await target.click();
  };

  await page.goto(`${base}/settings`);
  await page.getByLabel('Name').fill('Asha');
  await page.getByLabel('UPI ID').fill(upiId);
  await page.getByRole('button', { name: 'Save details' }).click();
  await page.getByRole('button', { name: 'Saved' }).waitFor();
  await page.getByRole('link', { name: 'Bills' }).click();
  await page.getByText('No bills yet').waitFor();
  await frame(1);
  await tap(page.getByRole('link', { name: 'Scan a bill' }));
  await page.getByLabel('Choose from Photos').setInputFiles(photo);
  await page.getByRole('progressbar').first().waitFor();
  await frame(0.9);
  await page
    .getByRole('heading', { level: 1, name: 'Check the bill' })
    .waitFor({ timeout: 90_000 });
  await page.getByText('Lines add up to the printed total').waitFor();
  await still('check');
  await frame(2.2);

  await tap(page.getByRole('button', { name: 'Add people' }));
  for (const name of friends) {
    await page.getByLabel('Friend’s name').fill(name);
    await page.keyboard.press('Enter');
    await page.getByRole('list', { name: 'People on this bill' }).getByText(name).waitFor();
    await frame(0.4);
  }
  await tap(page.getByRole('button', { name: 'Assign items' }));
  for (const [person, dishes] of Object.entries(had)) {
    await tap(page.getByRole('radio', { name: person, exact: true }), 0.35);
    for (const dish of dishes) {
      const row = page.getByRole('button', { name: new RegExp(`^${dish},`) });
      await row.click();
      await row.and(page.locator('[aria-pressed=true]')).waitFor();
      await frame(0.25);
    }
  }
  await still('assign');
  await frame(0.9);
  await tap(page.getByRole('button', { name: 'See amounts' }));
  await page.getByText('Shares add up to').waitFor();
  await frame(1.4);
  const card = page.getByRole('article', { name: 'Bea' });
  await card.evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60);
  });
  await still('pay');
  await frame(2.6);
  await context.close();
}

const dir = mkdtempSync(join(tmpdir(), 'nodues-demo-'));
const frames = { dir, list: [] };
await tour('light', frames);
await tour('dark', null);
await browser.close();

const last = frames.list.at(-1);
writeFileSync(
  join(dir, 'list.txt'),
  [
    ...frames.list.map(
      ({ file, seconds }) => `file '${file.replaceAll('\\', '/')}'\nduration ${seconds}`,
    ),
    // ffmpeg ignores the last duration unless the file is named again.
    `file '${last.file.replaceAll('\\', '/')}'`,
  ].join('\n'),
);
execFileSync('ffmpeg', [
  ...['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt')],
  '-vf',
  'fps=20,scale=360:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
  ...['-loop', '0', join(outDir, 'demo.gif')],
]);
rmSync(dir, { recursive: true });
console.log(`Made ${String(frames.list.length)} demo frames and the screenshots in docs/images.`);
