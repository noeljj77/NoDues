# Project status

_Last updated: 18 December 2026_

| Phase                        | Status                                    |
| ---------------------------- | ----------------------------------------- |
| 1. Scaffold                  | Done, waiting for checks on a real iPhone |
| 2. Split engine and UPI      | Done                                      |
| 3. Manual bill flow          | Next                                      |
| 4. OCR                       | Not started                               |
| 5. Parser and review screen  | Not started                               |
| 6. Polish                    | Not started                               |
| 7. Accounts and sync (later) | Not started                               |
| 8. Showcase                  | Not started                               |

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
- **Status bar style `default`** with light and dark `theme-color`; needs confirming on a real iPhone.

## Known issues

- `npm audit` reports moderate advisories in `minimatch`, a build-time dependency of `workbox-build`. Nothing from it ships to the phone. The suggested fix downgrades vite-plugin-pwa, so it is left until upstream updates.
- Repo description and topics are not set yet (the GitHub CLI isn't installed on the development machine).

## Next: Phase 3

Manual bill flow: type lines, add people, assign items, and see result cards with the QR code, Pay with UPI link and share text. Needs real-phone checks that the QR scans in GPay and PhonePe and fills in the right amount.
