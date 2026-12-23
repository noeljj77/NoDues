# NoDues

Snap a restaurant bill, tap who had what, and send everyone an exact UPI request. On-device OCR, offline-first React PWA.

No dues left hanging.

**Use it: [no-dues-two.vercel.app](https://no-dues-two.vercel.app)**. On an iPhone, open it in Safari and choose Share → Add to Home Screen.

> **Status:** scanning, splitting, UPI pay cards, history and backup all work, entirely on the phone. See [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Why

One person pays at the restaurant, then has to chase everyone else. Split apps make you type every item, so most groups just split the total evenly, which is unfair when one person had a starter and a drink and another only had roti.

NoDues reads the bill on your phone, lets you tap who shared each item, spreads GST, service charge, discount and round-off in proportion to what each person ate, and gives every friend a card with their exact amount, a UPI QR code and a message to send on WhatsApp.

## Features

- **Scan or type a bill.** The photo is read on your phone and never uploaded. Turn or crop it if it was taken sideways.
- **Fix anything that was misread.** Tap a line to see where it came from on the photo; the app warns when lines don't add up to the printed total.
- **Tap who had what.** Equal split by default, split by units (3 rotis: 2 to Arjun, 1 to Meera), or custom shares.
- **Exact to the paisa.** Everyone's amounts always add up to the bill total.
- **Pay cards.** Each friend gets their amount, an itemised breakdown, a UPI QR code to scan or send as a picture, a Pay with UPI link and share text.
- **Paid tracking and history.** Tick people off as they pay; settled bills move to History.
- **Works offline, no account.** Everything is stored on your phone.
- **Backup file.** Save everything, photos included, as one .zip wherever you like, and restore it on a new phone.
- **Sync, if you host it.** Off by default. Connect your own Supabase project and people can sign in to keep bills on all their devices. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Your money and privacy

- NoDues **never moves money**, never sees your bank details and **never asks for your UPI PIN**. Friends pay you in their own UPI app.
- Bill photos and the text read from them **stay on your phone**. There is no OCR server and no analytics.
- Friends' names and UPI IDs are stored only on the payer's phone, and in any backup file they save. Friends never need the app.

More in [PRIVACY.md](PRIVACY.md).

## How it's built

React 19, TypeScript (strict), Vite, Tailwind CSS 4, React Router 7, Dexie (IndexedDB) and vite-plugin-pwa. Money is integer paise throughout, and the split engine is pure TypeScript with property-based tests. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it yourself

Requires Node.js 22.12 or newer.

```sh
npm install
npm run dev          # http://localhost:5173
```

| Command             | What it does                                     |
| ------------------- | ------------------------------------------------ |
| `npm run dev`       | Development server                               |
| `npm run build`     | Production build with the offline service worker |
| `npm run preview`   | Serve the production build                       |
| `npm run typecheck` | TypeScript checks                                |
| `npm run lint`      | ESLint                                           |
| `npm test`          | Unit tests (Vitest)                              |
| `npm run test:e2e`  | Browser tests in iPhone WebKit (Playwright)      |
| `npm run icons`     | Regenerate app icons from `public/icon.svg`      |
| `npm run check:all` | Every check at once (needs `npm run db:start`)   |

To try it on an iPhone, see [PWA_SETUP.md](PWA_SETUP.md). To deploy, see [DEPLOYMENT.md](DEPLOYMENT.md).

## Licence

[MIT](LICENSE)
