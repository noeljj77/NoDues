# Database

NoDues stores everything on the phone in IndexedDB, through [Dexie](https://dexie.org). The schema lives in [`src/db/schema.ts`](src/db/schema.ts).

All money is integer paise. Ids are random UUIDs. Dates are ISO 8601 strings.

## Tables (version 1)

| Table         | Key                 | Indexes                                   | Holds                                                                                                                        |
| ------------- | ------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `bills`       | `id`                | `status`, `billedAt`, `updatedAt`         | title, restaurant, billedAt, payerPersonId, printedTotalPaise, status (draft, sent, settled), photoId, ocrEngine, timestamps |
| `billLines`   | `id`                | `billId`, `[billId+position]`             | kind (item, tax, service, discount, roundoff, other), name, qty, unitPaise, amountPaise, confidence, bbox, source            |
| `people`      | `id`                | `name`, `lastUsedAt`                      | name, upiId, isSelf                                                                                                          |
| `billPeople`  | `[billId+personId]` | `billId`, `personId`, `[billId+position]` | position (order added), paidAt                                                                                               |
| `assignments` | `[lineId+personId]` | `billId`, `lineId`, `personId`            | shares (whole number, default 1)                                                                                             |
| `photos`      | `id`                | `billId`                                  | the bill photo as a Blob, width, height                                                                                      |
| `settings`    | `key`               |                                           | app settings such as the payer's UPI ID                                                                                      |

Notes:

- Every owned row carries `ownerId`. Until accounts exist it is the constant `local`.
- `billPeople.position` records the order people were added to a bill; the split engine uses it to break ties.
- `assignments` also stores `billId`, so a whole bill's assignments load with one query.
- Discount lines are negative. A round-off line can be either sign.
- Photos are kept in their own table (instead of a `photo_path`) so bill lists load without reading blobs.

## Changing the schema

Add a new `this.version(n)` block in `NoDuesDB` with the changed stores and, if needed, an `upgrade()` function. Never edit an existing version block.

## Later: Supabase

When accounts and sync arrive, the same shapes become Postgres tables (snake_case) with row-level security on every table. Migrations will live in `supabase/migrations/` and be documented here.
