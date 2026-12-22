# Privacy

NoDues is built so that your bills stay yours. Everything is kept on your phone. There is no account unless whoever hosts the app has connected a database for sync, described [below](#accounts-and-sync-optional-off-by-default).

## What stays on your phone

- **Bill photos.** They are read on the phone itself. There is no OCR service, and photos are never uploaded unless you sign in and turn on photo backup (below). The copy kept with a bill is a new, smaller JPEG without the location or camera details of the original.
- **Everything you enter.** Bills, items, people, UPI IDs and who has paid are stored in your browser's IndexedDB on your phone. With no account, nothing else ever sees them.
- **Friends' details.** Names and UPI IDs are stored only on the payer's phone, and in the payer's own account if they sign in. Friends never need the app or an account.

## What NoDues never does

- It never moves money. Friends pay you in their own UPI app.
- It never sees your bank details.
- It never asks for your UPI PIN.
- It has no analytics, ads or trackers.

## Network use

After the app is installed, it works with no network. Without an account, the only network requests are loading the app itself and downloading the text-recognition models on the first scan. Neither includes anything about your bills.

## Accounts and sync (optional, off by default)

This applies only where sync has been set up; otherwise Settings shows no sign-in and none of this happens. Where it has, you can sign in from Settings, with Google or a code sent to your email, to keep your bills and friends on all your devices. NoDues works fully without an account.

When you sign in:

- **What is stored in your account:** your bills (restaurant, date, items, prices, tax and charges), the people on them with any UPI IDs you saved, who had what, and who has paid. The bills already on your phone join your account when you first sign in.
- **Bill photos stay on your phone** unless you turn on **Back up bill photos**, which is off by default. Turned on, photos (and what was read from them) are stored in a private bucket in your account. Turning it off removes them from your account.
- **Where:** a Supabase (Postgres) database. Row-level security means each account can read and change only its own rows; this is proven by database tests that try, as one user, to read, add, change and delete another user's data.
- **When you sign out**, your bills stay in your account and are removed from that phone. If some changes haven't reached your account yet, NoDues says so before you lose them.
- The app only ever uses Supabase's public key; it refuses to start if a secret key is in its settings.

## Backups

Your data lives only on your phone, so it goes if the phone is lost, the app is deleted or its website data is cleared. **Settings → Back up and restore** saves everything in one .zip file.

- The file is made on your phone and goes only where you save or send it.
- It isn't encrypted. It holds your bills, photos, friends' names and UPI IDs, so keep it somewhere private.
- Restoring adds the bills that aren't on the phone. Bills already there are never changed.

With an account, your account is a backup too (photos included, if photo backup is on).
