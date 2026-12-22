-- What someone's share was when they paid, so a bill changed later can show what's left.
alter table public.bill_people add column paid_paise bigint check (paid_paise >= 0);
