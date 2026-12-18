-- Row-level security: user B can't read, add to, change or delete anything of user A's.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(56);

-- Two users. A has a bill with a line, a person on it, an assignment and a backed-up photo.
insert into auth.users (id, instance_id, aud, role, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'a@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'b@example.test');

-- Tables and money columns.
select is(
  (select count(*)::int from pg_class
   where relnamespace = 'public'::regnamespace and relrowsecurity
     and relname in ('people', 'bills', 'bill_lines', 'bill_people', 'assignments', 'photos')),
  6, 'row-level security is on for every table');
select col_type_is('public', 'bills', 'printed_total_paise', 'bigint', 'bill totals are bigint paise');
select col_type_is('public', 'bill_lines', 'amount_paise', 'bigint', 'line amounts are bigint paise');
select col_type_is('public', 'bill_lines', 'unit_paise', 'bigint', 'unit prices are bigint paise');
select is((select public from storage.buckets where id = 'bill-photos'), false,
  'the photo bucket is private');

-- User A
set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok($$
  insert into people (id, name, is_self) values
    ('aaaaaaaa-1111-4000-8000-000000000001', 'Asha', true)
$$, 'A adds a person');
select lives_ok($$
  insert into bills (id, billed_at, payer_person_id, status, created_at, updated_at) values
    ('aaaaaaaa-2222-4000-8000-000000000001', now(), 'aaaaaaaa-1111-4000-8000-000000000001',
     'sent', now(), now())
$$, 'A adds a bill');
select lives_ok($$
  insert into bill_lines (id, bill_id, position, kind, name, qty, unit_paise, amount_paise,
    confidence, source) values
    ('aaaaaaaa-3333-4000-8000-000000000001', 'aaaaaaaa-2222-4000-8000-000000000001', 0, 'item',
     'Paneer Tikka', 2, 22000, 44000, 1, 'manual')
$$, 'A adds a line');
select lives_ok($$
  insert into bill_people (bill_id, person_id, position) values
    ('aaaaaaaa-2222-4000-8000-000000000001', 'aaaaaaaa-1111-4000-8000-000000000001', 0)
$$, 'A adds a person to the bill');
select lives_ok($$
  insert into assignments (line_id, person_id, bill_id, shares) values
    ('aaaaaaaa-3333-4000-8000-000000000001', 'aaaaaaaa-1111-4000-8000-000000000001',
     'aaaaaaaa-2222-4000-8000-000000000001', 1)
$$, 'A assigns the line');
select lives_ok($$
  insert into photos (id, bill_id, type, width, height, created_at) values
    ('aaaaaaaa-4444-4000-8000-000000000001', 'aaaaaaaa-2222-4000-8000-000000000001',
     'image/jpeg', 1200, 1600, now())
$$, 'A backs up a photo');
select lives_ok($$
  insert into storage.objects (bucket_id, name) values
    ('bill-photos', 'aaaaaaaa-0000-4000-8000-000000000001/aaaaaaaa-2222-4000-8000-000000000001.jpg')
$$, 'A stores a photo in their own folder');
select ok(
  (select changed_at > '2001-01-01' from people where id = 'aaaaaaaa-1111-4000-8000-000000000001'),
  'changed_at is set by the server');
select lives_ok($$
  update people set changed_at = '2000-01-01' where id = 'aaaaaaaa-1111-4000-8000-000000000001'
$$, 'A tries to backdate a change');
select ok(
  (select changed_at > '2001-01-01' from people where id = 'aaaaaaaa-1111-4000-8000-000000000001'),
  'a client can''t backdate changed_at');

-- User B
set local request.jwt.claims to '{"sub": "bbbbbbbb-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok($$
  insert into people (id, name, is_self) values
    ('bbbbbbbb-1111-4000-8000-000000000001', 'Bea', true)
$$, 'B adds a person');
select lives_ok($$
  insert into bills (id, billed_at, payer_person_id, status, created_at, updated_at) values
    ('bbbbbbbb-2222-4000-8000-000000000001', now(), 'bbbbbbbb-1111-4000-8000-000000000001',
     'draft', now(), now())
$$, 'B adds a bill');

-- B can't read A's rows.
select results_eq('select id from people', $$values ('bbbbbbbb-1111-4000-8000-000000000001'::uuid)$$,
  'B sees only their own people');
select results_eq('select id from bills', $$values ('bbbbbbbb-2222-4000-8000-000000000001'::uuid)$$,
  'B sees only their own bills');
select is_empty('select * from bill_lines', 'B sees none of A''s lines');
select is_empty('select * from bill_people', 'B sees none of A''s bill people');
select is_empty('select * from assignments', 'B sees none of A''s assignments');
select is_empty('select * from photos', 'B sees none of A''s photos');
select is_empty($$select * from storage.objects where bucket_id = 'bill-photos'$$,
  'B sees none of A''s stored photos');

-- B can't add rows as A or to A's bill.
select throws_ok($$
  insert into people (id, owner_id, name) values
    ('bbbbbbbb-1111-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Spy')
$$, '42501', null, 'B can''t add a person for A');
select throws_ok($$
  insert into bills (id, owner_id, billed_at, payer_person_id, status, created_at, updated_at)
  values ('bbbbbbbb-2222-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', now(),
    'aaaaaaaa-1111-4000-8000-000000000001', 'draft', now(), now())
$$, '42501', null, 'B can''t add a bill for A');
select throws_ok($$
  insert into bills (id, billed_at, payer_person_id, status, created_at, updated_at) values
    ('bbbbbbbb-2222-4000-8000-000000000003', now(), 'aaaaaaaa-1111-4000-8000-000000000001',
     'draft', now(), now())
$$, '42501', null, 'B can''t make A''s person pay a bill');
select throws_ok($$
  insert into bill_lines (id, bill_id, position, kind, name, qty, amount_paise, confidence, source)
  values ('bbbbbbbb-3333-4000-8000-000000000001', 'aaaaaaaa-2222-4000-8000-000000000001', 1,
    'item', 'Extra', 1, 100, 1, 'manual')
$$, '42501', null, 'B can''t add a line to A''s bill');
select throws_ok($$
  insert into bill_people (bill_id, person_id, position) values
    ('aaaaaaaa-2222-4000-8000-000000000001', 'bbbbbbbb-1111-4000-8000-000000000001', 1)
$$, '42501', null, 'B can''t join A''s bill');
select throws_ok($$
  insert into bill_people (bill_id, person_id, position) values
    ('bbbbbbbb-2222-4000-8000-000000000001', 'aaaaaaaa-1111-4000-8000-000000000001', 1)
$$, '42501', null, 'B can''t put A''s person on their own bill');
select throws_ok($$
  insert into assignments (line_id, person_id, bill_id, shares) values
    ('aaaaaaaa-3333-4000-8000-000000000001', 'bbbbbbbb-1111-4000-8000-000000000001',
     'bbbbbbbb-2222-4000-8000-000000000001', 1)
$$, '42501', null, 'B can''t assign A''s line through their own bill');
select throws_ok($$
  insert into photos (id, bill_id, type, width, height, created_at) values
    ('bbbbbbbb-4444-4000-8000-000000000001', 'aaaaaaaa-2222-4000-8000-000000000001',
     'image/jpeg', 10, 10, now())
$$, '42501', null, 'B can''t add a photo to A''s bill');
select throws_ok($$
  insert into storage.objects (bucket_id, name) values
    ('bill-photos', 'aaaaaaaa-0000-4000-8000-000000000001/planted.jpg')
$$, '42501', null, 'B can''t store a photo in A''s folder');

-- B can't change A's rows: updates find nothing.
select is_empty($$update people set name = 'x'
  where id = 'aaaaaaaa-1111-4000-8000-000000000001' returning 1$$,
  'B can''t change A''s people');
select is_empty($$update bills set title = 'x', deleted_at = now()
  where id = 'aaaaaaaa-2222-4000-8000-000000000001' returning 1$$,
  'B can''t change or delete A''s bill');
select is_empty($$update bill_lines set amount_paise = 1
  where id = 'aaaaaaaa-3333-4000-8000-000000000001' returning 1$$,
  'B can''t change A''s lines');
select is_empty($$update bill_people set paid_at = now()
  where bill_id = 'aaaaaaaa-2222-4000-8000-000000000001' returning 1$$,
  'B can''t mark A''s friends paid');
select is_empty($$update assignments set shares = 9
  where bill_id = 'aaaaaaaa-2222-4000-8000-000000000001' returning 1$$,
  'B can''t change A''s assignments');
select is_empty($$update photos set width = 1
  where bill_id = 'aaaaaaaa-2222-4000-8000-000000000001' returning 1$$,
  'B can''t change A''s photos');
select is_empty($$update storage.objects set name = 'bbbbbbbb-0000-4000-8000-000000000001/x.jpg'
  where bucket_id = 'bill-photos' returning 1$$,
  'B can''t move A''s stored photo');

-- Or delete them.
select is_empty($$delete from assignments returning 1$$,
  'B can''t delete A''s assignments');
select is_empty($$delete from bill_people
  where bill_id = 'aaaaaaaa-2222-4000-8000-000000000001' returning 1$$,
  'B can''t delete A''s bill people');
select is_empty($$delete from bill_lines returning 1$$,
  'B can''t delete A''s lines');
select is_empty($$delete from photos returning 1$$,
  'B can''t delete A''s photos');
select is_empty($$delete from bills
  where id = 'aaaaaaaa-2222-4000-8000-000000000001' returning 1$$,
  'B can''t delete A''s bill');
select is_empty($$delete from people
  where id = 'aaaaaaaa-1111-4000-8000-000000000001' returning 1$$,
  'B can''t delete A''s people');

-- Or take their own rows over to A.
select throws_ok($$
  update bills set owner_id = 'aaaaaaaa-0000-4000-8000-000000000001'
  where id = 'bbbbbbbb-2222-4000-8000-000000000001'
$$, '42501', null, 'B can''t hand a bill to A');
select throws_ok($$
  update bills set payer_person_id = 'aaaaaaaa-1111-4000-8000-000000000001'
  where id = 'bbbbbbbb-2222-4000-8000-000000000001'
$$, '42501', null, 'B can''t make A''s person the payer of B''s bill');

-- Signed out, nothing at all.
reset role;
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select throws_ok('select * from bills', '42501', null, 'signed out, bills can''t be read');
select throws_ok('select * from people', '42501', null, 'signed out, people can''t be read');
select is_empty($$select * from storage.objects where bucket_id = 'bill-photos'$$,
  'signed out, stored photos can''t be seen');

-- A's data is all still there, unchanged.
reset role;
select is((select title from bills where id = 'aaaaaaaa-2222-4000-8000-000000000001'), '',
  'A''s bill title is unchanged');
select is((select deleted_at from bills where id = 'aaaaaaaa-2222-4000-8000-000000000001'), null,
  'A''s bill is not deleted');
select is((select amount_paise from bill_lines where id = 'aaaaaaaa-3333-4000-8000-000000000001'),
  44000::bigint, 'A''s line amount is unchanged');
select is((select paid_at from bill_people where bill_id = 'aaaaaaaa-2222-4000-8000-000000000001'),
  null, 'A''s friend is still unpaid');
select is((select count(*)::int from assignments
  where bill_id = 'aaaaaaaa-2222-4000-8000-000000000001'), 1, 'A''s assignment is still there');

select * from finish();
rollback;
