-- pgTAP: the privacy baseline (migrations 20261019000033_privacy_fixes, 20261019000034_hide_exact_times;
-- findings S-01..S-06 in docs/SECURITY.md). Run with `supabase test db` (needs Docker). Each block
-- failed before its fix:
--   other people get weeks, never exact dates or times; you get your own exactly;
--   who made a place, and when, is not readable;
--   the feed hides Just me places; dares only between connected people, never across a block,
--   never completed by a Just me visit, and without exact times;
--   a note's photo must be its author's; only the follow status is editable.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

-- Ana; Ben follows her; Cam is a stranger; Dee followed her until she blocked him.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'ana@privacy.test'),
  ('00000000-0000-0000-0000-0000000005b2', 'ben@privacy.test'),
  ('00000000-0000-0000-0000-0000000005c3', 'cam@privacy.test'),
  ('00000000-0000-0000-0000-0000000005d4', 'dee@privacy.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-0000000005a1', 'ana_pv', 'Ana'),
  ('00000000-0000-0000-0000-0000000005b2', 'ben_pv', 'Ben'),
  ('00000000-0000-0000-0000-0000000005c3', 'cam_pv', 'Cam'),
  ('00000000-0000-0000-0000-0000000005d4', 'dee_pv', 'Dee');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-0000000005b2', '00000000-0000-0000-0000-0000000005a1', 'accepted'),
  ('00000000-0000-0000-0000-0000000005d4', '00000000-0000-0000-0000-0000000005a1', 'accepted');

-- Ana's places: a cafe (shared), a bench (Just me), a bar (for the dare).
insert into places (id, name, category, location, created_by) values
  ('00000000-0000-0000-0000-0000000005f1', 'pv cafe', 'coffee', st_setsrid(st_makepoint(-73.951, 40.711), 4326)::geography, '00000000-0000-0000-0000-0000000005a1'),
  ('00000000-0000-0000-0000-0000000005f2', 'pv bench', 'park', st_setsrid(st_makepoint(-73.952, 40.712), 4326)::geography, '00000000-0000-0000-0000-0000000005a1'),
  ('00000000-0000-0000-0000-0000000005f3', 'pv bar', 'bar', st_setsrid(st_makepoint(-73.953, 40.713), 4326)::geography, '00000000-0000-0000-0000-0000000005a1');
insert into visits (user_id, place_id, status, score, first_visited_on, only_me) values
  ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f1', 'been', 9, '2026-10-15', false),
  ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f2', 'been', 8, '2026-10-15', true);
insert into thoughts (id, user_id, place_id, body, visited_on, shared, photo_path) values
  ('00000000-0000-0000-0000-0000000005e1', '00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f1',
   'window seat', '2026-10-15', true, '00000000-0000-0000-0000-0000000005a1/note.jpg');

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- S-06: weeks for others, exact for you.
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select is((select first_visited_on from sync_visits(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  '2026-10-12'::date, 'a friend sees the week you first went, not the day');
select is((select extract(isodow from updated_at at time zone 'UTC') = 1 and (updated_at at time zone 'UTC')::time = '00:00'
           from sync_visits(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  true, 'a friend sees the week you last changed a place, not the second');
select is((select visited_on from sync_thoughts(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  '2026-10-12'::date, 'a friend sees the week of your note');
select is((select (created_at at time zone 'UTC')::time from sync_thoughts(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  '00:00'::time, 'and not when you wrote it');
select is((select count(*)::int from sync_visits(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  1, 'sync_visits keeps Just me places hidden');
select throws_ok($$ select first_visited_on from visits $$, '42501', null, 'exact first-visit dates are not readable directly');
select throws_ok($$ select updated_at from visits $$, '42501', null, 'nor exact change times');
select throws_ok($$ select visited_on from thoughts $$, '42501', null, 'nor exact note dates');
select lives_ok($$ select user_id, place_id, score from visits $$, 'the rest of a visible visit still reads');

select pg_temp.as_user('00000000-0000-0000-0000-0000000005a1');
select is((select first_visited_on from sync_visits(array['00000000-0000-0000-0000-0000000005a1'::uuid]) where place_id = '00000000-0000-0000-0000-0000000005f1'),
  '2026-10-15'::date, 'you see your own exact date');
select is((select visited_on from sync_thoughts(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  '2026-10-15'::date, 'and your own note''s date');
select is((select count(*)::int from sync_visits(array['00000000-0000-0000-0000-0000000005a1'::uuid])),
  2, 'and your Just me place');

-- S-01: who made a place, and when.
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select throws_ok($$ select created_by from places $$, '42501', null, 'who pinned a place first is not readable');
select throws_ok($$ select created_at from places $$, '42501', null, 'nor when');
select lives_ok($$ select id, name, category from places $$, 'a visible place still reads');

-- S-03: the feed.
select is((select count(*)::int from activity where actor_id = '00000000-0000-0000-0000-0000000005a1' and place_id = '00000000-0000-0000-0000-0000000005f2'),
  0, 'the feed hides a Just me place');
select is((select count(*)::int from activity where actor_id = '00000000-0000-0000-0000-0000000005a1' and place_id = '00000000-0000-0000-0000-0000000005f1'),
  1, 'and shows a shared one');

-- S-02: dares.
select pg_temp.as_user('00000000-0000-0000-0000-0000000005a1');
select lives_ok($$ select block_user('00000000-0000-0000-0000-0000000005d4') $$, 'Ana blocks Dee');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005c3');
select throws_ok($$ insert into dares (from_user, to_user, place_id) values (auth.uid(), '00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f3') $$,
  '42501', null, 'a stranger can''t dare you');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005d4');
select throws_ok($$ insert into dares (from_user, to_user, place_id) values (auth.uid(), '00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f3') $$,
  '42501', null, 'someone you blocked can''t dare you');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select lives_ok($$ insert into dares (from_user, to_user, place_id) values (auth.uid(), '00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f3') $$,
  'a follower can dare you');
reset role;
insert into visits (user_id, place_id, status, score) values ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005f3', 'want', null);
update visits set only_me = true where place_id = '00000000-0000-0000-0000-0000000005f3';
update visits set status = 'been', score = 8 where place_id = '00000000-0000-0000-0000-0000000005f3';
select is((select status::text from dares where place_id = '00000000-0000-0000-0000-0000000005f3'), 'open', 'a Just me visit completes no dare');
update visits set only_me = false, score = 8.5 where place_id = '00000000-0000-0000-0000-0000000005f3';
select is((select status::text || ' ' || ((completed_at at time zone 'UTC')::time = '00:00')::text from dares where place_id = '00000000-0000-0000-0000-0000000005f3'),
  'completed true', 'a shared visit completes it, stamped with the week only');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select throws_ok($$ select completed_at from dares $$, '42501', null, 'the dare''s times are not readable');

-- S-04: photos.
select ok(private.photo_visible(auth.uid(), '00000000-0000-0000-0000-0000000005a1/note.jpg'), 'a follower sees a photo on a shared note');
select throws_ok($$ select save_thought(gen_random_uuid(), '00000000-0000-0000-0000-0000000005f1', 'mine now', '2026-10-19', '00000000-0000-0000-0000-0000000005a1/note.jpg') $$,
  'P0001', 'photo must be in your folder', 'you can''t point your note at someone else''s photo');
select throws_ok($$ select save_thought('00000000-0000-0000-0000-0000000005e1', '00000000-0000-0000-0000-0000000005f1', 'edited', '2026-10-19') $$,
  'P0001', 'not your note', 'nor edit someone else''s note');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005c3');
select ok(not private.photo_visible(auth.uid(), '00000000-0000-0000-0000-0000000005a1/note.jpg'), 'a stranger doesn''t');
reset role;
select throws_ok($$ insert into thoughts (user_id, place_id, body, photo_path) values ('00000000-0000-0000-0000-0000000005c3', '00000000-0000-0000-0000-0000000005f1', 'x', '00000000-0000-0000-0000-0000000005a1/note.jpg') $$,
  '23514', null, 'no note row can point at another person''s photo');

-- S-05: follows.
select pg_temp.as_user('00000000-0000-0000-0000-0000000005a1');
select throws_ok($$ update follows set follower_id = '00000000-0000-0000-0000-0000000005c3' where followee_id = auth.uid() $$,
  '42501', null, 'you can''t rewrite who follows you');
reset role;

select * from finish();
rollback;
