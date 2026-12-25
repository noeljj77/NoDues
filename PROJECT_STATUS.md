# Project status

_Last updated: 25 December 2026_

| Phase                       | Status                                       |
| --------------------------- | -------------------------------------------- |
| 1. Scaffold                 | Done, waiting for checks on a real iPhone    |
| 2. Split engine and UPI     | Done                                         |
| 3. Manual bill flow         | Done, waiting for real-phone UPI checks      |
| 4. OCR                      | Done, waiting for the iPhone 12 speed check  |
| 5. Parser and review screen | Done, waiting for real bill photos           |
| 6. Polish                   | Done, waiting for VoiceOver and speed checks |
| 7. Accounts and sync        | Done, switched off (the app is local-only)   |
| 8. Showcase                 | Done, waiting for your review                |

The app is live at <https://no-dues-two.vercel.app>. Every push to `main` updates it.

## Phase 8: showcase

- README with a demo, light and dark screenshots, install and first-bill steps, and how the split maths works. `node scripts/make-showcase.mjs` remakes the pictures from the real app and a made-up bill.
- Version 1.0.0.

Acceptance:

- [ ] Someone new can install and use it from the README alone. Needs a try by someone who hasn't seen it.

## Payment and editing fixes

Found by testing the app as an impatient user, with odd amounts, and on a narrow phone. Each has a test:

- **Payments**: Mark as not paid takes back only the latest payment. A friend who paid and then had nothing is shown as owed their money back. A friend who paid keeps that payment if they are taken off the bill and added again. Bills where nobody owes anything go to History, including ones already waiting.
- **Amounts**: while a price is missing or can't be read, the pay cards hide the QR codes, and the Bills tab shows the total as typed.
- **Items**: joining two items that different friends had asks who had it, and can be undone. A price that can't be read stays in red when its line is joined. Undo after deleting an item brings back who had it.

Checks: typecheck, lint and formatting clean; 364 unit tests and 34 iPhone WebKit tests pass.

Found but not fixed yet: double-tapping Remove or Delete line can hit what's underneath, two open tabs can overwrite each other's prices, Done on a friend's details doesn't save, and typing a date on a computer keyboard can save the wrong one.

## First real receipt

A supermarket receipt from the UAE read none of its items. Fixed: a tax code after the price ("4.49 T"), TOT as a total, phone numbers and card payments taken as items, a date run into its label, and stray characters after the shop's name. A bill in another currency now shows a warning on the check screen and the pay cards, because every price and UPI request is in rupees.

## Backup file

- **Settings → Back up and restore** saves bills, friends, payment details and photos as one .zip, and adds the missing bills from one. The Bills tab links to it on a new phone.
- **Reminder** on the Bills tab when changed bills have gone two weeks without a backup. Not now puts it off for two more.

Still to check on a real iPhone: saving the file to iCloud Drive from the share sheet, and restoring it.

## Fixes before Phase 8

A full check of the app, with a test for each fix that can be tested without a phone:

- **Bills and payments**: a line with no price no longer stops the others from saving, and is still there when you come back. A settled bill opens again when an edit means someone still owes. Cards remember what a friend paid, so if the bill changes they ask only for what's left.
- **Reading bills**: dishes with a charge's name in them (RO Water, Vat 69), quantities with decimals, a rate printed before the quantity, serial numbers, whole-rupee totals and a tax summary below the total. The bill's own date is used.
- **Sync**: the phone fetches before it sends. A bill edited on one phone and deleted on another comes back whole, and someone taken off a bill on one phone but given an item on the other stays on it. Photos move four at a time. No connection no longer shows as "sign in again".
- **Screens**: unfinished bills can be deleted, sideways photos can be turned and cropped, QR codes can be sent as a picture, and a screen that fails to load offers to reload. Undo when assigning items keeps later changes.
- **Privacy**: the photo kept with a bill is a new JPEG without location or camera details. The wording about where data is kept changes when you're signed in.
- **Checks**: `npm run check:all` runs everything.

New database migration: `20261222000000_paid_amount.sql`. It must be in your Supabase project (`supabase db push`) before anyone signs in with this version.

Still to check on a real iPhone: sharing the QR picture to WhatsApp, and dragging the crop corners.

## Phase 1: Scaffold

Built:

- Vite 8, React 19, TypeScript 6 in strict mode (plus `noUncheckedIndexedAccess`), ESLint with type-checked rules (no `any`), Prettier, LF line endings.
- Tailwind CSS 4 theme with the iOS system palette in light and dark, the system font following Dynamic Type, tabular figures for money, safe-area padding and reduced motion.
- React Router 7 with a bottom tab bar (Bills, History, Friends, Settings), large titles that collapse into a translucent nav bar, empty states, placeholder New bill screens and a Not found screen.
- Installable PWA: manifest, generated icons (including maskable and Apple touch icon), iPhone meta tags, Workbox service worker with offline fallback.
- Dexie schema for bills, lines, people, per-bill people, assignments, photos and settings, with tests.
- Playwright tests in iPhone WebKit against the production build; GitHub Actions runs typecheck, lint, formatting, unit tests and browser tests on every push.
- Docs: README, ARCHITECTURE, DATABASE, DEPLOYMENT, PWA_SETUP, PRIVACY, MIT licence, `.env.example`, `vercel.json`.

Checks: typecheck, lint and formatting clean; 8 unit tests and 10 iPhone WebKit tests passing.

Acceptance:

- [ ] Installs to the iPhone Home Screen and opens full screen. Covered by tests for the manifest, icons and meta tags; needs a check on a real iPhone over HTTPS (see the checklist in PWA_SETUP.md).
- [x] CI runs typecheck, lint and tests on every push.
- [x] git log shows only noeljj77, and no private tooling files are in the repo.

## Phase 7: Accounts and sync

Built:

- **Database** (`supabase/migrations/`): six tables with the same shapes as the phone (people, bills, lines, people on a bill, assignments, photo details), money as integer paise, soft deletes (`deleted_at`) so other devices learn of them, and a server-set `changed_at` on every write. Row-level security on every table: people and bills belong to their owner, everything else only through a bill you own, and signed-out callers can't reach any table. Backed-up photos go in a private `bill-photos` bucket, one folder per account.
- **Database tests** (`supabase/tests/database/rls.test.sql`): 56 pgTAP checks that one account can't read, add, change or delete another's bills, lines, people, assignments, photo details or stored photos, and can't move a row into someone else's account.
- **Outbox**: every change on the phone is queued in the same IndexedDB transaction as the change itself, so nothing is saved without also being queued to send. Bills made offline wait there until the phone is back online.
- **Sync engine** (`src/sync/engine.ts`): sends queued changes table by table (a refused row is retried alone so it doesn't hold up the rest), fetches what changed since the last time with a 2-minute overlap, never overwrites a change that hasn't been sent, merges duplicate people that two phones made, and backs up photos only when you turn that on. Tested against an in-memory account server.
- **Account screen** (`/settings/account`): sign in with Google or with a 6-digit code sent by email. Shows sync status (up to date, changes waiting, offline, sign in again), Sync now, the photo backup switch, and Sign out, which warns about unsent changes and photos that aren't backed up. Sync runs after every change, when the phone comes back online and when the app is opened.
- **Safety**: the app refuses to start if a Supabase secret (service-role) key is in its environment. Signing in on a phone with bills already on it adds them to the account. A different account signing in starts with photo backup off, and is turned away while the first account still has unsent changes. Signing out waits for a sync under way before emptying the phone.
- **iPhone sync tests** (`tests/e2e-sync/`): two WebKit iPhones against local Supabase in Docker. A bill made offline syncs when the connection comes back and shows up on the second iPhone, and signing out keeps the bill in the account and takes it off the iPhone.
- CI has two new jobs: the database tests and the sync tests. Docs: DATABASE.md, PRIVACY.md, DEPLOYMENT.md, ARCHITECTURE.md, README and `.env.example`.

Reviews: a security review of the row-level security, storage policies, sign-in and secret-key check found no problems. A code review found three sign-in problems, all fixed with tests: a second account inherited the first one's photo backup setting, signing in to a different account dropped unsent changes, and signing out during a sync could leave rows behind. A cleanup pass batched the database work in sync and removed duplicated table lists.

Checks: typecheck, lint and formatting clean; 296 unit tests, 18 iPhone WebKit tests, 2 iPhone sync tests and 56 database tests pass.

Acceptance:

- [x] RLS tests prove users can't see each other's data (56 pgTAP checks, run in CI).
- [x] Bills made offline sync when back online (iPhone sync test, run in CI).

## Phase 6: Polish

Built:

- **Paid tracking**: each friend's pay card has a Mark as paid button. Paid cards show the date and hide the QR code; Mark as not paid undoes it. The top of the cards says how many have paid. Once everyone who owes something has paid, the bill is settled and moves to History; unticking anyone brings it back.
- **History** (`/history`): settled bills grouped by month, newest first, with search by restaurant, friend or month and a "no bills match" state. Bills reopen on their pay cards, and Edit still works; a settled bill stays in History after a fix.
- **Friends** (`/friends`): saved friends in alphabetical order. Tap one to rename them or add a UPI ID (checked as you save), or to delete them with Undo. Two friends can't share a name, because bills find friends by name.
- **Undo** as a toast for deleting a line (Phase 5), removing someone from a bill, taking someone off an item, deleting a bill (from its pay cards) and deleting a friend. No confirm dialogs anywhere.
- Bill rows on Bills and History say who was there ("Asha, Ravi and Zoya").
- Accessibility pass: every control on every screen has a name and is at least 44 points tall (checked by script at 390 × 844); avatars always carry initials; paid status is text, not just colour. Every screen checked in light and dark.

Checks: typecheck, lint and formatting clean; 270 unit tests and 18 iPhone WebKit tests pass. The browser journey now scans a bill, fixes a price, adds four friends, removes one by mistake and undoes it, removes another, assigns everything, checks four equal shares of ₹433.00, marks everyone paid, finds the bill in History by searching a friend's name and reopens it.

Acceptance:

- [ ] The 60-second photo-to-links goal is met on a real bill (needs a real phone; see below).
- [ ] VoiceOver can complete the full flow (needs a real iPhone; see below).

## Phase 5: Parser and review screen

Built:

- **Test bills** (`scripts/make-test-bills.mjs`): 19 invented bills, from cafés to dhabas, rendered as photos with tilt, crumpling, skew, fading, shadows, two-line items, whole-rupee prices, service charge, discounts, IGST, packing and round-off. Each has an `.expected.json` (what's printed) and what both readers saw on it (`scripts/read-test-bills.mjs`).
- **Parser** (`src/parser/`, pure TypeScript): reads numbers with common misreads fixed (O→0, l→1, S→5), Indian grouping and a comma as decimal point; finds the restaurant, items (name, quantity, price, amount), tax, service, discount, round-off and other charges, and the printed subtotal and total. Joins items wrapped over two lines. Keeps numbers that belong to a dish's name ("Chicken 65"). When the quantity, price and amount disagree, the printed amount wins and the line is marked to check.
- **Check the bill** (`/bills/:id/lines` for scanned bills): the photo sits above the lines and follows you down the page; tapping or editing a line frames its box on the photo. Tap the photo to open it full screen with pinch, drag, double-tap and zoom buttons. Doubtful prices have an amber underline and a note ("The bill shows 2 × ₹90.00 for ₹160.00"), with a Looks right button. Each line has options: split into two, join with the next, delete (with Undo). The printed total is editable, and the footer says "Lines add up to the printed total" or how much the lines are short or over.
- The old "What NoDues read" screen is gone; scanned drafts reopen on the review screen.

Checks: typecheck, lint and formatting clean; 264 unit tests and 18 iPhone WebKit tests pass. The browser journey scans a tilted bill, checks every line and the total, breaks and fixes a price, deletes and restores a line, opens the full-screen photo, then adds a friend, assigns everything and checks the pay cards.

Acceptance:

- [x] At least 85% of item lines parse correctly with no edits: 100% of 95 item lines across 19 test bills with the main reader (every bill exact, including totals); 86% with the backup reader.
- [x] Every parse that doesn't match the printed total shows the gap (unit tests and the browser journey).
- [ ] The brief asks for at least 15 real bill photos. The test bills are invented, because real ones would be public in the repo; real photos are still needed (see below).

## Phase 4: OCR

Built:

- **Scan screen** (`/new/scan`): take a photo or choose one from Photos, with tips. While reading it shows the photo, the stage (straightening, first-time download with MB count, finding text, line N of M) and a Stop reading button. Clear errors for no internet on the first scan, unopenable files, no text found and failed reads.
- **What NoDues read** (`/bills/:id/scan`): the photo, straightened the way the reader saw it, with a box round every line, and the lines listed; doubtful ones are marked Check and boxed in orange. Tapping a line highlights its box. Phase 5 replaces this with the parsed review.
- **Image prep** (`src/ocr/imagePrep.ts`): shrink to 1600 px, greyscale, contrast stretch, and straightening by projection profile of the print's edges (ignores a dark table round the bill).
- **PaddleOCR** (PP-OCRv5 mobile detection + English recognition, ONNX) on ONNX Runtime Web in a Web Worker. Detection post-processing, CTC decoding and line grouping are pure functions with tests. Each line keeps its box and confidence.
- **Tesseract.js backup**: loaded only if a phone can't run PaddleOCR; reads the prepared photo in single-block mode.
- **Offline**: the first scan downloads the runtime and models (about 27 MB uncompressed) with progress into Cache Storage; later scans need no network. Old files are cleared after app updates. The Tesseract backup is cached by the service worker. The scan and pay-card screens are lazy-loaded but precached.
- Photos are stored as bytes, with what was read, in IndexedDB. Scanned drafts stay on the Bills tab.
- Model sources, licences and checksums: `THIRD_PARTY_NOTICES.md`. Test bill photos come from `scripts/make-test-bills.mjs`.

Checks: typecheck, lint and formatting clean; 193 unit tests and 18 iPhone WebKit tests pass. The browser tests scan a tilted bill and check every line, scan again offline after a reload, and stop a scan. On a desktop PC a bill reads in about 3 seconds.

Acceptance:

- [ ] A clear bill photo is read in under 8 seconds on an iPhone 12 (needs a real phone; see below).
- [x] Scanning works offline after the first model download (iPhone WebKit test).

## Phase 3: Manual bill flow

Built:

- **Items** (`/bills/:id/lines`): restaurant, date, items with a quantity stepper and price, and tax, service charge, discount, round-off and other charges. Saves as you type; half-typed prices are flagged in red and never saved over good ones.
- **Who's splitting** (`/bills/:id/people`): you (the payer) plus friends, with recent friends one tap away. Coloured avatars always carry initials.
- **Who had what** (`/bills/:id/assign`): pick a person (or Everyone) in the bar at the bottom, then tap items. Touch and hold an item, or use its shares button, to split by units in a bottom sheet. Results stay blocked until every item is assigned.
- **Pay cards** (`/bills/:id`): one card per person, highest amount first, with their items, share of tax and charges, a UPI QR code, Pay with UPI link, WhatsApp message and Copy UPI ID button. Your own card says "Your share" and has no QR. The first time, it asks for your name and UPI ID.
- **Bills tab** lists bills waiting to be paid; **Settings** edits your name and UPI ID.
- Storage functions in `src/db/bills.ts`, with tests, and exact rupee input parsing (`parseRupees`).

Checks: typecheck, lint and formatting clean; 165 unit tests and 15 iPhone WebKit tests passing. The browser journey types a 6-item bill for 4 people, checks every card's amount, decodes the QR code on the page and checks it matches the Pay with UPI link, and checks the WhatsApp message.

Acceptance:

- [x] A typed 6-item bill for 4 people produces correct cards.
- [ ] The QR scans in GPay and PhonePe and pre-fills the right amount. The QR is proven to decode to the exact link in tests; scanning it with real UPI apps needs a real phone (see below).

## Phase 2: Split engine and UPI

Built (pure TypeScript, no React, no I/O):

- `src/lib/money.ts`: `formatInr` (₹1,23,456.00, Indian grouping, no float rounding) and `paiseToDecimal`.
- `src/split/`: `largestRemainder` (BigInt products; leftover paise to the largest fraction, then the larger weight, then the person added first), `splitBill`, `unassignedItemIds`, `everyoneAssignments`, and `SplitError` with a code and the line ids involved.
- `src/upi/`: `validateUpiId` with friendly messages (never guesses a handle), `formatUpiAmount`, `buildUpiNote` ("NoDues: Barbeque Nation 18 Dec", 50 characters at most), `buildUpiUri` (person-to-person only: `pa`, `pn`, `am`, `cu`, `tn`), `buildShareText` for WhatsApp, and `renderUpiQrSvg` (dark on white, quiet zone, labelled for screen readers).

Checks: typecheck, lint and formatting clean; 107 unit tests and 10 iPhone WebKit tests passing.

Acceptance:

- [x] The worked example matches the table to the paisa: Arjun ₹542.51, Bea ₹322.00, Chetan ₹248.49.
- [x] Property tests pass for 10,000 random bills: totals always add up to the bill, nobody pays below zero, everyone is within one paisa of their exact share of the charges.
- [x] The QR code decodes back to exactly the UPI link (checked with a QR decoder in the tests). Scanning in GPay and PhonePe is a Phase 3 check on real phones.

## Decisions and deviations

- **All non-item lines are spread as one amount.** Tax, service charge, other charges, discount and round-off are added together and spread once by item totals. This matches the worked example exactly; spreading CGST and SGST separately would give Bea ₹322.01 and Chetan ₹248.48.
- **React Router 7** as specified, although 8 is out. **TypeScript 6.0**, because typescript-eslint doesn't support TypeScript 7 yet.
- **Dexie live queries instead of TanStack Query** until sync arrives in Phase 7.
- **System font stack** (SF Pro on iPhone) instead of self-hosted fonts: SF Pro can't be self-hosted on the web, and the system font already follows Dynamic Type.
- **Accent colour: iOS system green.** Light mode uses the accessible green #248A3D so white text on it passes contrast.
- **Photos have their own table** (`photos`) instead of a `photo_path` column, and `bills.photoId` points at it.
- **`billPeople.position`** records the order people were added, for the split engine's tie-break. **`assignments.billId`** lets a whole bill's assignments load in one query.
- **Persistent storage** (`navigator.storage.persist()`) is ready but will be requested when the first bill is saved, not on first launch, to avoid a permission prompt in some browsers.
- **Bills whose total is below zero are rejected** (a discount bigger than everything else). If nobody has a priced item, charges are split equally.
- **UPI text fields are plain ASCII**: accents are dropped (Café → Cafe) and other characters removed, because some UPI apps reject them. The `@` in the UPI ID is left unencoded for apps that don't decode `%40`.
- **QR codes use error correction level M** and are always dark on white, even in dark mode.
- **Your name and UPI ID are asked for on the pay cards** the first time, as well as in Settings, so the first bill doesn't need a detour.
- **Friends are matched by name** across bills (ignoring case), so a saved friend is reused when you type their name again.
- **Empty drafts are cleared** when you return to the Bills tab.
- **Deleting a friend keeps their record, hidden**, so past bills still show their name. Adding the same name to a new bill brings them back.
- **A friend's UPI ID is only for your records.** Payments always go to the payer's UPI ID.
- **A bill settles when everyone with something to pay has paid.** Friends who owe ₹0 aren't waited for.
- **NoDues is local-only for now.** Sync is built and tested but stays switched off, because there's no Supabase project for it. The backup file is how bills survive a lost phone. CSV export still belongs with the later Export feature.
- **Restoring never overwrites.** Bills already on the phone are left alone. A backup friend is joined to one here with the same name unless their UPI IDs differ, and someone else's backup never becomes this phone's "you".
- **Test bills are invented, not real photos**, so the public repo holds no one's real bill. They cover the layouts and damage the brief lists.
- **On bills that print paise, a bare whole number is not read as money above the items** (table numbers, pincodes), unless the items themselves are in whole rupees.
- **Reviewing and editing share one screen**: scanned bills open on the same items screen as typed ones, with the photo, notes and total check added.
- **Status bar style `default`** with light and dark `theme-color`; needs confirming on a real iPhone.
- **Backed-up photos are stored at `<user id>/<photo id>.jpg`**, not `<bill id>.jpg`, so a deleted photo's path is known without its row (the outbox keeps only keys).
- **Last push wins for each row.** A change on the phone that hasn't been sent is never overwritten by one fetched from the account.
- **Signing out empties the phone**; everything synced stays in the account. Sign out warns about unsent changes and photos that aren't backed up.
- **Email sign-in uses a 6-digit code**, because a Home Screen app on iPhone can't open a magic link.
- **Photo backup is set per device and is off by default.** Deleting a photo always removes it from the account. Turning backup off removes every photo from the account; other phones keep their own copies.
- **Duplicate people from two phones** (each phone's "you", or friends with the same name) merge into the record with the smaller id, so every phone picks the same one.
- **A second account can't sign in while the first has unsent changes**; the Account screen asks you to sign in to the first account again, or to sign out first.

## Known issues

- `npm audit` reports moderate advisories in `minimatch`, a build-time dependency of `workbox-build`. Nothing from it ships to the phone. The suggested fix downgrades vite-plugin-pwa, so it is left until upstream updates.

## Needs a real phone

1. Open a bill's pay cards and scan a friend's QR code with GPay, PhonePe and Paytm. Check the payee name, the amount and the note, then back out without paying.
2. Tap Pay with UPI on the phone and see which UPI app opens and whether it keeps the amount.
3. Send a WhatsApp message from a card.
4. Scan a real restaurant bill and time it from tapping the photo to seeing the lines (target: under 8 seconds on an iPhone 12; the first scan also downloads the reader).
5. Turn on Airplane Mode and scan again.
6. Time a real bill from photo to pay cards (target: under 60 seconds for 6 items and 4 friends).
7. Turn on VoiceOver and go through scan, review, people, assign, pay cards and marking paid.
8. Scan 15 or more real restaurant bills and note which lines needed fixing. Send the photos only if you're happy for them to be public.

## If you turn on accounts later

Not needed for the local-only app. Sync stays hidden until these are done. DEPLOYMENT.md has the details.

1. Create a Supabase project. Put its URL and anon (publishable) key in `.env.local` and in Vercel as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Never the service-role key.
2. In Authentication → Emails, paste `supabase/templates/sign-in-code.html` into the Magic Link and Confirm signup templates.
3. In Authentication → URL Configuration, set the Site URL to the Vercel URL and add `https://<your-domain>/settings/account` and `http://localhost:5173/settings/account` to the redirect URLs.
4. Create a Google OAuth web client (the Vercel URL as a JavaScript origin, `https://<ref>.supabase.co/auth/v1/callback` as the redirect URI) and turn on the Google provider in Supabase with its client ID and secret.
5. Apply the database: `npx supabase login`, `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
