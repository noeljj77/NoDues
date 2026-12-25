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
| `outbox`      | `id` (`table        | key`)                                     | `table`                                                                                                                      | version 2: rows changed on this phone and not yet sent to the account (table, key, revision, refusals) |

Notes:

- Every owned row carries `ownerId`: the constant `local` with no account, the user id once signed in. Signing in adopts `local` rows into the account.
- `billPeople.position` records the order people were added to a bill; the split engine uses it to break ties.
- `billPeople.paidPaise` is what someone's share was when they paid. If the bill then goes up and they pay again, `earlierPayments` keeps what was there before, so taking back the top-up doesn't lose it. `bills.removedPayments` keeps what someone had paid when they were taken off the bill, in case they are added again. Both are saved in backups but not sent to an account.
- `assignments` also stores `billId`, so a whole bill's assignments load with one query.
- Discount lines are negative. A round-off line can be either sign.
- Photos are kept in their own table (instead of a `photo_path`) so bill lists load without reading blobs.

## Changing the schema

Add a new `this.version(n)` block in `NoDuesDB` with the changed stores and, if needed, an `upgrade()` function. Never edit an existing version block.

## Supabase (accounts and sync)

The same shapes as Postgres tables in snake_case, created by [`supabase/migrations/20261218000000_sync_tables.sql`](supabase/migrations/20261218000000_sync_tables.sql): `people`, `bills`, `bill_lines`, `bill_people`, `assignments` and `photos`.

- Money columns (`printed_total_paise`, `unit_paise`, `amount_paise`) are `bigint` paise.
- Every table has `changed_at`, set by a trigger to the server's clock on every write (a client can't backdate it), and `deleted_at`. The app never removes rows: a delete sets `deleted_at`, so other devices learn of it, and Undo clears it again.
- `bills` and `people` have `owner_id` (defaulting to `auth.uid()`). Child rows have no owner of their own: they belong to whoever owns their bill. `bills.updated_at` is when the bill was edited on a phone; `changed_at` is when the server heard of it.
- `photos` only holds bills whose photo is backed up. The image is in the private `bill-photos` bucket at `<user id>/<photo id>.jpg`.

Row-level security is on for every table, for signed-in users only (`anon` has no access at all):

| Table                      | Read, change, delete                         | Add or change to                                               |
| -------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| `people`                   | `owner_id = auth.uid()`                      | `owner_id = auth.uid()`                                        |
| `bills`                    | `owner_id = auth.uid()`                      | `owner_id = auth.uid()` and paid by one of your own people     |
| `bill_lines`, `photos`     | through a bill you own                       | a bill you own                                                 |
| `bill_people`              | through a bill you own                       | a bill you own and one of your own people                      |
| `assignments`              | through a bill you own                       | a bill you own, a line on that bill and one of your own people |
| `storage.objects` (photos) | bucket `bill-photos`, first folder = your id | same                                                           |

[`supabase/tests/database/rls.test.sql`](supabase/tests/database/rls.test.sql) proves it with pgTAP: user B can't read, add to, change or delete any of user A's people, bills, lines, bill people, assignments or photos, can't hand rows to A or use A's people, and signed-out users see nothing. Run it with `npm run db:start` then `npm run test:db` (Docker needed); CI runs it on every push.

### How sync works

1. Every write to a synced table on the phone also writes an `outbox` entry in the same transaction (`src/sync/outbox.ts`), so a change can't be saved without being queued.
2. Sync sends queued rows table by table (people, bills, lines, bill people, assignments, photos), reading each row as it is at that moment; a row that's gone is sent as deleted. An entry is cleared only if the row didn't change again while it was being sent. A row the server refuses stays queued, marked, without holding up the rest.
3. It then fetches rows changed since the last fetch (by `changed_at`, with a two-minute overlap), skipping any row this phone has changed and not yet sent. They are written through a second connection that doesn't queue them.
4. Two phones that each made a "you", or saved the same friend, end up with duplicates; they're merged into the record with the smaller id, so every phone picks the same one.

Sync runs on sign-in, a moment after each change, when the phone comes back online, when the app is opened, and every five minutes while it's open.
