-- NoDues sync tables: the same shapes as the phone's IndexedDB, in snake_case.
--
-- * All money is integer paise in bigint columns.
-- * Rows are never removed by the app: a delete sets deleted_at, so other devices learn of it.
-- * changed_at is set by the server on every write. Devices pull rows changed since they last
--   looked, so it can't be trusted from the client.
-- * Row-level security on every table: people and bills belong to owner_id; lines, people on a
--   bill, assignments and photos belong to whoever owns their bill.

-- Sets changed_at to the time of the write, whatever the client sent.
create function public.set_changed_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.changed_at := clock_timestamp();
  return new;
end;
$$;

create table public.people (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 200),
  upi_id text check (char_length(upi_id) <= 200),
  is_self boolean not null default false,
  last_used_at timestamptz,
  forgotten boolean not null default false,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);

create table public.bills (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 500),
  restaurant text check (char_length(restaurant) <= 500),
  billed_at timestamptz not null,
  payer_person_id uuid not null references public.people (id) on delete cascade,
  printed_total_paise bigint,
  status text not null check (status in ('draft', 'sent', 'settled')),
  photo_id uuid,
  ocr_engine text check (ocr_engine in ('paddle', 'tesseract')),
  created_at timestamptz not null,
  -- When the bill was last edited on a phone. changed_at is when the server last heard of it.
  updated_at timestamptz not null,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);

create table public.bill_lines (
  id uuid primary key,
  bill_id uuid not null references public.bills (id) on delete cascade,
  position integer not null check (position >= 0),
  kind text not null check (kind in ('item', 'tax', 'service', 'discount', 'roundoff', 'other')),
  name text not null check (char_length(name) <= 500),
  qty integer not null check (qty >= 1),
  unit_paise bigint,
  -- Signed: a discount is negative, a round-off can be either.
  amount_paise bigint not null,
  confidence double precision not null check (confidence between 0 and 1),
  bbox jsonb,
  source text not null check (source in ('ocr', 'manual')),
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);

create table public.bill_people (
  bill_id uuid not null references public.bills (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  -- Order the person was added; the split engine breaks ties with it.
  position integer not null check (position >= 0),
  paid_at timestamptz,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (bill_id, person_id)
);

create table public.assignments (
  line_id uuid not null references public.bill_lines (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  bill_id uuid not null references public.bills (id) on delete cascade,
  shares integer not null check (shares >= 1),
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (line_id, person_id)
);

-- Only for bills whose photo is backed up (off by default). The photo itself is in the
-- bill-photos bucket at <owner id>/<photo id>.jpg.
create table public.photos (
  id uuid primary key,
  bill_id uuid not null references public.bills (id) on delete cascade,
  type text not null check (type in ('image/jpeg', 'image/png', 'image/webp')),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  ocr jsonb,
  created_at timestamptz not null,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);

create index people_owner_changed on public.people (owner_id, changed_at);
create index bills_owner_changed on public.bills (owner_id, changed_at);
create index bills_payer on public.bills (payer_person_id);
create index bill_lines_bill on public.bill_lines (bill_id);
create index bill_lines_changed on public.bill_lines (changed_at);
create index bill_people_person on public.bill_people (person_id);
create index bill_people_changed on public.bill_people (changed_at);
create index assignments_bill on public.assignments (bill_id);
create index assignments_person on public.assignments (person_id);
create index assignments_changed on public.assignments (changed_at);
create index photos_bill on public.photos (bill_id);
create index photos_changed on public.photos (changed_at);

create trigger people_changed_at before insert or update on public.people
  for each row execute function public.set_changed_at();
create trigger bills_changed_at before insert or update on public.bills
  for each row execute function public.set_changed_at();
create trigger bill_lines_changed_at before insert or update on public.bill_lines
  for each row execute function public.set_changed_at();
create trigger bill_people_changed_at before insert or update on public.bill_people
  for each row execute function public.set_changed_at();
create trigger assignments_changed_at before insert or update on public.assignments
  for each row execute function public.set_changed_at();
create trigger photos_changed_at before insert or update on public.photos
  for each row execute function public.set_changed_at();

-- Signed-in users only. Nobody signed out can touch any of it.
revoke all on public.people, public.bills, public.bill_lines, public.bill_people,
  public.assignments, public.photos from anon, public;
grant select, insert, update, delete on public.people, public.bills, public.bill_lines,
  public.bill_people, public.assignments, public.photos to authenticated;
revoke execute on function public.set_changed_at() from anon, authenticated, public;

alter table public.people enable row level security;
alter table public.bills enable row level security;
alter table public.bill_lines enable row level security;
alter table public.bill_people enable row level security;
alter table public.assignments enable row level security;
alter table public.photos enable row level security;

-- people: your own.
create policy people_select on public.people for select to authenticated
  using (owner_id = (select auth.uid()));
create policy people_insert on public.people for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy people_update on public.people for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy people_delete on public.people for delete to authenticated
  using (owner_id = (select auth.uid()));

-- bills: your own, paid by one of your own people.
create policy bills_select on public.bills for select to authenticated
  using (owner_id = (select auth.uid()));
create policy bills_insert on public.bills for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.people p
      where p.id = payer_person_id and p.owner_id = (select auth.uid())
    )
  );
create policy bills_update on public.bills for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.people p
      where p.id = payer_person_id and p.owner_id = (select auth.uid())
    )
  );
create policy bills_delete on public.bills for delete to authenticated
  using (owner_id = (select auth.uid()));

-- bill_lines: through a bill you own.
create policy bill_lines_select on public.bill_lines for select to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy bill_lines_insert on public.bill_lines for insert to authenticated
  with check (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy bill_lines_update on public.bill_lines for update to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy bill_lines_delete on public.bill_lines for delete to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));

-- bill_people: one of your people on a bill you own.
create policy bill_people_select on public.bill_people for select to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy bill_people_insert on public.bill_people for insert to authenticated
  with check (
    exists (
      select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.people p where p.id = person_id and p.owner_id = (select auth.uid())
    )
  );
create policy bill_people_update on public.bill_people for update to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ))
  with check (
    exists (
      select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.people p where p.id = person_id and p.owner_id = (select auth.uid())
    )
  );
create policy bill_people_delete on public.bill_people for delete to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));

-- assignments: one of your people on a line of a bill you own.
create policy assignments_select on public.assignments for select to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy assignments_insert on public.assignments for insert to authenticated
  with check (
    exists (
      select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.bill_lines l where l.id = line_id and l.bill_id = assignments.bill_id
    )
    and exists (
      select 1 from public.people p where p.id = person_id and p.owner_id = (select auth.uid())
    )
  );
create policy assignments_update on public.assignments for update to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ))
  with check (
    exists (
      select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.bill_lines l where l.id = line_id and l.bill_id = assignments.bill_id
    )
    and exists (
      select 1 from public.people p where p.id = person_id and p.owner_id = (select auth.uid())
    )
  );
create policy assignments_delete on public.assignments for delete to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));

-- photos: through a bill you own.
create policy photos_select on public.photos for select to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy photos_insert on public.photos for insert to authenticated
  with check (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy photos_update on public.photos for update to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));
create policy photos_delete on public.photos for delete to authenticated
  using (exists (
    select 1 from public.bills b where b.id = bill_id and b.owner_id = (select auth.uid())
  ));

-- Backed-up bill photos: a private bucket, one folder per user.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bill-photos', 'bill-photos', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy bill_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'bill-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy bill_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'bill-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy bill_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'bill-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'bill-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy bill_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'bill-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
