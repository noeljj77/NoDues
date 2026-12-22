# Architecture

NoDues is an offline-first, iPhone-first progressive web app. Everything runs on the phone: there is no server in the first release.

## Pipeline

```
Bill photo → Image prep → OCR worker → Bill parser → Review and edit → Assign items → Split engine → UPI pay cards
```

Nothing in this pipeline sends data off the device.

## Modules

| Folder          | Responsibility                                                                      | Status  |
| --------------- | ----------------------------------------------------------------------------------- | ------- |
| `src/app/`      | App entry and routes                                                                | Done    |
| `src/ui/`       | iOS-style building blocks: large-title screen, tab bar, grouped lists, empty states | Started |
| `src/styles/`   | Tailwind theme: iOS system colours, Dynamic Type text sizes, light and dark         | Done    |
| `src/domain/`   | Shared types (`BillLine`, `Person`, `Assignment`, `Paise`)                          | Done    |
| `src/db/`       | Dexie schema for IndexedDB; repositories later                                      | Schema  |
| `src/lib/`      | Small helpers: ids, money formatting, dates                                         | Started |
| `src/split/`    | Pure split engine in integer paise                                                  | Next    |
| `src/upi/`      | UPI ID validation, `upi://pay` links, QR codes, share text                          | Next    |
| `src/ocr/`      | OCR engine interface, PaddleOCR (ONNX Runtime Web) worker, Tesseract.js fallback    | Later   |
| `src/parser/`   | OCR lines to a parsed bill                                                          | Later   |
| `src/features/` | Screens: bills, capture, review, people, assign, results, history, settings         | Shells  |

`src/split/`, `src/upi/` and `src/parser/` are pure TypeScript with no React and no I/O, so they can be tested exhaustively.

## Money

All money is integer paise (₹245.50 = 24550). There are no floats in money maths.

The split engine divides every amount with the **largest remainder method**: floor each person's exact share, then hand out the leftover paise one at a time to the largest fractional parts. Ties go to the larger weight, then to the person added first. Multiplications inside the division use `BigInt`, so they never overflow.

Items are split by shares (1 each for an equal split, units for a quantity split). All other lines (tax, service charge, other charges, discount and round-off) are added into one net amount and spread once, in proportion to each person's item total. Spreading once keeps every person within one paisa of their exact share, and the per-person totals always add up to the bill total. The engine asserts this and throws if it ever doesn't hold.

## State and storage

- IndexedDB through Dexie holds bills, lines, people, per-bill people, assignments, photos (as blobs) and settings. See [DATABASE.md](DATABASE.md).
- Screens read from the database with Dexie live queries; the bill being edited will live in a small Zustand store.
- Backups (`src/backup/`) are a plain .zip: `nodues.json` plus the photos, read and written one photo at a time. Every value is checked on the way in. Restoring adds missing bills, each in its own transaction, and never changes one that's already there.
- Accounts and sync (`src/sync/`) are optional, and off unless Supabase keys are set. IndexedDB stays the source of truth: every write to a synced table is recorded in an `outbox` table in the same transaction (a Dexie middleware), and sync fetches the rows other devices changed, settles any clash, then sends those rows to Supabase. Rows from the account are written through a second connection that doesn't record them. Deletes are soft (`deleted_at`) so other devices learn of them. An unsent change on the phone wins over an older one from the account, and a bill edited here but deleted elsewhere is sent back whole. Supabase loads lazily, only when someone signs in. See [DATABASE.md](DATABASE.md).

## Offline

vite-plugin-pwa generates a Workbox service worker that precaches the app shell and serves `index.html` for every route. OCR models will be cached after the first scan. See [PWA_SETUP.md](PWA_SETUP.md).

## Design

Native iOS look: system colours with higher-contrast text variants for dim restaurants, the system font (SF Pro on iPhone) following Dynamic Type, large titles that collapse into a translucent nav bar, a bottom tab bar, inset grouped lists, light and dark themes, and 44-point touch targets. Money is always set in tabular figures with Indian digit grouping. Motion is short and switches off under Reduce Motion.

## Testing

- Unit tests: Vitest, with fast-check property tests for the split engine.
- Browser tests: Playwright in iPhone WebKit against the production build.
- CI runs typecheck, lint, formatting, unit tests and browser tests on every push.
