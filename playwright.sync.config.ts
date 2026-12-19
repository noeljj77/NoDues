import { defineConfig, devices } from '@playwright/test';

/**
 * Sync tests: two iPhones signing in to the local Supabase (`npm run db:start`). The app is
 * built in `localdb` mode, which reads the local project's URL and public key from .env.localdb.
 */
const port = 4174;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests/e2e-sync',
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${String(port)}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 15'] } }],
  webServer: {
    command: `npx vite build --mode localdb --outDir dist-localdb && npx vite preview --outDir dist-localdb --port ${String(port)} --strictPort`,
    port,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
