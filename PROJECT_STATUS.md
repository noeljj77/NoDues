# Project status

_Last updated: 18 December 2026_

| Phase                        | Status                                      |
| ---------------------------- | ------------------------------------------- |
| 1. Scaffold                  | Done, waiting for checks on a real iPhone   |
| 2. Split engine and UPI      | Done                                        |
| 3. Manual bill flow          | Done, waiting for real-phone UPI checks     |
| 4. OCR                       | Done, waiting for the iPhone 12 speed check |
| 5. Parser and review screen  | Next                                        |
| 6. Polish                    | Not started                                 |
| 7. Accounts and sync (later) | Not started                                 |
| 8. Showcase                  | Not started                                 |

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
- **Paid tracking, History, undo and deleting bills** are Phase 6, as planned; bills stay on the Bills tab until then.
- **Status bar style `default`** with light and dark `theme-color`; needs confirming on a real iPhone.

## Known issues

- `npm audit` reports moderate advisories in `minimatch`, a build-time dependency of `workbox-build`. Nothing from it ships to the phone. The suggested fix downgrades vite-plugin-pwa, so it is left until upstream updates.
- Repo description and topics are not set yet (the GitHub CLI isn't installed on the development machine).

## Needs a real phone

1. Open a bill's pay cards and scan a friend's QR code with GPay, PhonePe and Paytm. Check the payee name, the amount and the note, then back out without paying.
2. Tap Pay with UPI on the phone and see which UPI app opens and whether it keeps the amount.
3. Send a WhatsApp message from a card.
4. Scan a real restaurant bill and time it from tapping the photo to seeing the lines (target: under 8 seconds on an iPhone 12; the first scan also downloads the reader).
5. Turn on Airplane Mode and scan again.

## Next: Phase 5

Parser and review screen: at least 15 real bill fixtures, the parser, the photo-linked review screen and the total check.
