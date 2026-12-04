-- pgTAP: plans with friends (migration 20261021000047_plans). Only you see your plans in the app;
-- anyone with the link votes through vote_plan, only for the plan's places, and reads only the
-- places and votes through public_plan (never the votes table itself).
-- Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000d101', 'ana@plans.test');
insert into profiles (id, handle, display_name) values ('00000000-0000-0000-0000-00000000d101', 'ana_pl', 'Ana');
insert into places (id, name, category, location) values
  ('00000000-0000-0000-0000-00000000e101', 'Option A', 'food', st_setsrid(st_makepoint(-73.95, 40.72), 4326)::geography),
  ('00000000-0000-0000-0000-00000000e102', 'Not an option', 'food', st_setsrid(st_makepoint(-73.96, 40.72), 4326)::geography);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d101","role":"authenticated"}';
insert into plans (id, user_id, title, slug) values ('00000000-0000-0000-0000-00000000f101', '00000000-0000-0000-0000-00000000d101', 'Friday', 'dddddddddddd');
insert into plan_options (plan_id, place_id) values ('00000000-0000-0000-0000-00000000f101', '00000000-0000-0000-0000-00000000e101');
reset role;

set local role anon;
select ok(vote_plan('dddddddddddd', '00000000-0000-0000-0000-00000000e101', 'voter-key-1', 'Mo', true), 'anyone with the link can vote');
select ok(not vote_plan('dddddddddddd', '00000000-0000-0000-0000-00000000e102', 'voter-key-1', 'Mo', true), 'but only for the plan''s places');
select ok(not vote_plan('dddddddddddd', '00000000-0000-0000-0000-00000000e101', 'voter-key-2', '', true), 'and with a name');
select is(jsonb_array_length(public_plan('dddddddddddd')->'options'->0->'votes'), 1, 'the page shows the votes');
select throws_ok('select count(*) from plan_votes', '42501', null, 'the votes table itself is closed');
select throws_ok('select count(*) from plans', '42501', null, 'plans themselves aren''t readable without signing in');
reset role;

select * from finish();
rollback;
