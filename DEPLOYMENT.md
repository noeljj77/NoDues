# Deployment

NoDues is a static site: `npm run build` writes everything to `dist/`. It is hosted on Vercel from the GitHub repository, at <https://no-dues-two.vercel.app>.

Bills are stored on the phone per web address, so moving to a new address means backing up on the old one and restoring on the new one.

## Vercel

1. In Vercel, choose **Add New → Project** and import `noeljj77/NoDues`.
2. Vercel detects Vite. Keep the defaults:
   - Build command: `npm run build`
   - Output directory: `dist`
   - Node.js version: 22.x
3. Leave the environment variables empty. NoDues then runs entirely on the phone.
4. Deploy. Every push to `main` deploys to production; other branches get preview URLs.

[`vercel.json`](vercel.json) does three things:

- Sends every route without a file extension to `index.html`, so deep links such as `/history` work.
- Serves `sw.js` with `Cache-Control: no-cache`, so phones pick up new versions of the app promptly.
- Adds basic security headers, and allows the camera for this site only.

## Updates on phones

The service worker updates itself: when a new version is deployed, an open app downloads it in the background and uses it on the next launch.

## Supabase (accounts and sync)

Optional, and off unless you do this: without these variables the app keeps everything on the phone and shows no sign-in.

1. Create a Supabase project. Put its URL and anon (publishable) key in Vercel's environment variables as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see [`.env.example`](.env.example)), and in `.env.local` for development. Never add the service-role or secret key: the app refuses to start with one.
2. Apply the database: `npx supabase login`, `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
3. Email sign-in uses a 6-digit code, because a Home Screen app on iPhone can't open a magic link. In Authentication → Emails, paste [`supabase/templates/sign-in-code.html`](supabase/templates/sign-in-code.html) into the Magic Link and Confirm signup templates (it shows `{{ .Token }}`).
4. In Authentication → URL Configuration, set the Site URL to the Vercel URL and add `https://<your-domain>/settings/account` (and `http://localhost:5173/settings/account`) to the redirect URLs.
5. Google: create a Web OAuth client in Google Cloud with the Vercel URL as a JavaScript origin and `https://<ref>.supabase.co/auth/v1/callback` as the redirect URI, then turn on the Google provider in Supabase with its client ID and secret.

Local development: `npm run db:start` runs Supabase in Docker on ports 56321–56329, `npm run dev -- --mode localdb` points the app at it (put the local URL and publishable key from `npx supabase status` in `.env.localdb`), and the sign-in emails land in Mailpit at http://127.0.0.1:56324.
