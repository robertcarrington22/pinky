-- pgTAP: what App Review requires (20261013000031_app_store.sql): block, report, account
-- deletion's leftovers, and the review sign-in check. Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'jess@as.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'mo@as.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'pat@as.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-0000000000e1', 'jess_as', 'Jess'),
  ('00000000-0000-0000-0000-0000000000e2', 'mo_as', 'Mo'),
  ('00000000-0000-0000-0000-0000000000e3', 'pat_as', 'Pat');
-- Jess and Mo follow each other; Mo and Pat have both been to Mo's bench.
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2', 'accepted'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1', 'accepted');
insert into places (id, name, category, location, created_by) values
  ('00000000-0000-0000-0000-0000000000f1', 'mo as secret bench', 'park', st_setsrid(st_makepoint(-73.951, 40.711), 4326)::geography, '00000000-0000-0000-0000-0000000000e2'),
  ('00000000-0000-0000-0000-0000000000f2', 'mo as shared spot', 'park', st_setsrid(st_makepoint(-73.952, 40.712), 4326)::geography, '00000000-0000-0000-0000-0000000000e2');
insert into visits (user_id, place_id, score) values
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f1', 9),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f2', 8),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000f2', 7);
insert into private.review_login (email, code_sha256)
values ('review@as.test', encode(extensions.digest('424242', 'sha256'), 'hex'));

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- Block.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-0000000000e2'), 2, 'before: Jess sees Mo''s map');
select lives_ok($$ select block_user('00000000-0000-0000-0000-0000000000e2') $$, 'Jess blocks Mo');
select is((select count(*)::int from follows where '00000000-0000-0000-0000-0000000000e2' in (follower_id, followee_id)), 0, 'block ends follows both ways');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-0000000000e2'), 0, 'Jess no longer sees Mo''s map');
select is((select count(*)::int from profiles where handle = 'mo_as'), 0, 'Mo is gone from Jess''s people search');
select is((select count(*)::int from my_blocks()), 1, 'Jess sees Mo in her blocked list');
select throws_ok($$ insert into follows (follower_id, followee_id) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2') $$,
  '42501', null, 'Jess can''t follow Mo across her block');
select throws_ok($$ select block_user('00000000-0000-0000-0000-0000000000e1') $$, 'P0001', 'cannot block yourself', 'no blocking yourself');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is((select count(*)::int from profiles where handle = 'jess_as'), 0, 'Jess is gone from Mo''s people search');
select is((select count(*)::int from blocks), 0, 'Mo can''t see that Jess blocked him');
select throws_ok($$ insert into follows (follower_id, followee_id) values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1') $$,
  '42501', null, 'Mo can''t send Jess a follow request');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select lives_ok($$ select unblock_user('00000000-0000-0000-0000-0000000000e2') $$, 'Jess unblocks Mo');
select is((select count(*)::int from profiles where handle = 'mo_as'), 1, 'after unblocking, Mo is findable again');

-- Report.
select lives_ok($$ select report_user('00000000-0000-0000-0000-0000000000e3', 'offensive', 'rude photo') $$, 'Jess reports Pat');
select throws_ok($$ select report_user('00000000-0000-0000-0000-0000000000e3', 'not a reason') $$, '23514', null, 'only known reasons');
select throws_ok($$ select * from private.reports $$, '42501', null, 'reports are not readable from the app');
reset role;
select is((select reported_handle from private.reports where reporter_id = '00000000-0000-0000-0000-0000000000e1'), 'pat_as', 'the report keeps who was reported');

-- Account deletion leftovers.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok($$ select delete_user_data('00000000-0000-0000-0000-0000000000e2') $$, '42501', null, 'the app can''t call delete_user_data');
reset role;
insert into score_history (user_id, place_id, score) values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f1', 9);
select is(delete_user_data('00000000-0000-0000-0000-0000000000e2') ->> 'places', '1', 'delete_user_data removes only the place nobody else has');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000e2';
select is((select count(*)::int from places where id = '00000000-0000-0000-0000-0000000000f1'), 0, 'Mo''s private bench is gone');
select is((select created_by from places where id = '00000000-0000-0000-0000-0000000000f2'), null::uuid, 'the shared spot stays, unsigned');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-0000000000e2')
        + (select count(*)::int from score_history where user_id = '00000000-0000-0000-0000-0000000000e2')
        + (select count(*)::int from profiles where id = '00000000-0000-0000-0000-0000000000e2'), 0, 'nothing of Mo''s is left');

-- Review sign-in.
select is(review_login_check('Review@as.test ', '424242'), true, 'the review email and code pass');
select is(review_login_check('review@as.test', '000000'), false, 'a wrong code fails');

select * from finish();
rollback;
