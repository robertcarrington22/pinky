-- pgTAP: your lists are yours (migration 20261021000046_lists). Only you read or change them in
-- the app; the shared link's page (public_list) leaves out Just me places and unshared notes.
-- Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000b001', 'ana@lists.test'),
  ('00000000-0000-0000-0000-00000000b002', 'cam@lists.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-00000000b001', 'ana_ls', 'Ana'),
  ('00000000-0000-0000-0000-00000000b002', 'cam_ls', 'Cam');
insert into places (id, name, category, location) values
  ('00000000-0000-0000-0000-00000000a001', 'Shown Cafe', 'coffee', st_setsrid(st_makepoint(-73.95, 40.72), 4326)::geography),
  ('00000000-0000-0000-0000-00000000a002', 'Hidden Bar', 'bar', st_setsrid(st_makepoint(-73.96, 40.72), 4326)::geography);
insert into visits (user_id, place_id, status, score, only_me) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000a001', 'been', 9, false),
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000a002', 'been', 7, true);
insert into thoughts (user_id, place_id, body, shared) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000a001', 'Shared line', true),
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000a001', 'Private line', false);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000b001","role":"authenticated"}';
insert into lists (id, user_id, title, slug) values ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000b001', 'Mine', 'aaaaaaaaaaaa');
insert into list_items (list_id, place_id, position) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000a001', 0),
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000a002', 1);
select is((select count(*)::int from list_items), 2, 'you see your list''s places');
select throws_ok($$insert into lists (user_id, title, slug) values ('00000000-0000-0000-0000-00000000b002', 'Not mine', 'bbbbbbbbbbbb')$$, '42501', null, 'no list in someone else''s name');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000b002","role":"authenticated"}';
select is((select count(*)::int from lists), 0, 'others never see your lists in the app');
reset role;

set local role anon;
select is(jsonb_array_length(public_list('aaaaaaaaaaaa')->'places'), 1, 'the shared page leaves out the Just me place');
select is(public_list('aaaaaaaaaaaa')->'places'->0->>'note', 'Shared line', 'and shows only a shared note');
select is(public_list('cccccccccccc'), null, 'a wrong link shows nothing');
reset role;

select * from finish();
rollback;
