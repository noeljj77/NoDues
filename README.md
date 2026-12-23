# NoDues

Snap a restaurant bill, tap who had what, and send everyone an exact UPI request. On-device OCR, offline-first React PWA.

No dues left hanging.

**[Open NoDues](https://no-dues-two.vercel.app)**

<p align="center">
  <img src="docs/images/demo.gif" width="300" alt="Scanning a restaurant bill, adding three friends, tapping who had what, and getting a payment QR code for each person">
</p>

## Install it on your iPhone

1. Open [no-dues-two.vercel.app](https://no-dues-two.vercel.app) in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open NoDues from its new icon, and use it from there every time: Safari may keep a separate set of bills.

It also runs in the browser on Android and computers. There is nothing to sign up for.

## Split your first bill

1. In **Settings**, save your name and UPI ID, so friends know where to pay.
2. Tap **Scan a bill** and photograph it. Stay online the first time, while the bill reader downloads; after that it works offline.
3. Check the lines against the photo and fix any that were misread. NoDues tells you when they don't add up to the printed total.
4. Add your friends, then pick each person and tap what they had.
5. Send each friend their card. They scan the QR code in any UPI app, and you tick them off once the money arrives.

| Check the bill                                                                                                                                                                                                                        | Tap who had what                                                                                                                                                                                                     | Send the request                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/check-dark.png"><img src="docs/images/check-light.png" width="250" alt="The scanned lines beside the bill photo, adding up to the printed total"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/assign-dark.png"><img src="docs/images/assign-light.png" width="250" alt="Dishes with the initials of everyone who shared them"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/pay-dark.png"><img src="docs/images/pay-light.png" width="250" alt="One friend’s exact share with a UPI QR code"></picture> |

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

## How the split maths works

Say the table orders ₹1,060 of food, and the bill adds 2.5% CGST and 2.5% SGST (₹53 in all), for a total of **₹1,113.00**.

| Item          | Price | Who had it        |
| ------------- | ----: | ----------------- |
| Paneer Tikka  |  ₹440 | Arjun and Bea     |
| 3 Butter Naan |  ₹180 | Arjun 2, Chetan 1 |
| Lassi         |  ₹180 | Arjun and Chetan  |
| Dal Makhani   |  ₹260 | All three         |

1. **Split each item** between the people who had it, by share. The dal is ₹86.67, ₹86.67 and ₹86.66, because ₹260 doesn't divide by three.
2. **Add up everything that isn't an item** (tax, service charge, discount, round-off) into one amount, here ₹53.
3. **Spread that amount in proportion to what each person ate.** Arjun had ₹516.67 of the ₹1,060, so his tax is ₹25.8335.
4. **Round without losing a paisa.** Everyone's share is rounded down, then the paise left over go to whoever lost the most in rounding. A tie goes to the person who ate more, then to whoever was added first.

|           |          Food |        Tax |          Pays |
| --------- | ------------: | ---------: | ------------: |
| Arjun     |       ₹516.67 |     ₹25.84 |   **₹542.51** |
| Bea       |       ₹306.67 |     ₹15.33 |   **₹322.00** |
| Chetan    |       ₹236.66 |     ₹11.83 |   **₹248.49** |
| **Total** | **₹1,060.00** | **₹53.00** | **₹1,113.00** |

Amounts are whole paise, never decimals, so nothing drifts. If the shares ever failed to add up to the bill, NoDues would refuse to show them. This example is [one of the tests](src/split/splitBill.test.ts), along with thousands of randomly made bills.

## Good to know

- **Rupees only.** UPI requests are in rupees. NoDues warns you when a scanned bill is in another currency, but doesn't convert it.
- **Printed bills in English read best.** Handwriting and other scripts need typing in.
- **Your bills are only on your phone.** Save a backup file from Settings now and then.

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
