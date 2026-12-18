# Deployment

NoDues is a static site: `npm run build` writes everything to `dist/`. It is hosted on Vercel from the GitHub repository.

## Vercel

1. In Vercel, choose **Add New → Project** and import `noeljj77/NoDues`.
2. Vercel detects Vite. Keep the defaults:
   - Build command: `npm run build`
   - Output directory: `dist`
   - Node.js version: 22.x
3. No environment variables are needed yet.
4. Deploy. Every push to `main` deploys to production; other branches get preview URLs.

[`vercel.json`](vercel.json) does three things:

- Sends every route without a file extension to `index.html`, so deep links such as `/history` work.
- Serves `sw.js` with `Cache-Control: no-cache`, so phones pick up new versions of the app promptly.
- Adds basic security headers, and allows the camera for this site only.

## Updates on phones

The service worker updates itself: when a new version is deployed, an open app downloads it in the background and uses it on the next launch.

## Later: Supabase

When accounts and sync arrive, the Supabase URL and anon key go in Vercel's environment variables (see [`.env.example`](.env.example)). The service-role key must never be added to the app's environment.
