-- pgTAP: sending a place to a friend (20261020000044_sends.sql, on the dares rules of
-- 20261019000033_privacy_fixes.sql). Only between connected people; the recipient answers; a
-- score completes it unless the visit is Just me; a block hides it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'jess@send.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'mo@send.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'pat@send.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'jess_send', 'Jess'),
  ('00000000-0000-0000-0000-0000000000c2', 'mo_send', 'Mo'),
  ('00000000-0000-0000-0000-0000000000c3', 'pat_send', 'Pat');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', 'accepted'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'accepted');
insert into places (id, name, category, location) values
  ('00000000-0000-0000-0000-0000000000d1', 'send test lilia', 'food', st_setsrid(st_makepoint(-73.95, 40.71), 4326)::geography),
  ('00000000-0000-0000-0000-0000000000d2', 'send test bench', 'park', st_setsrid(st_makepoint(-73.96, 40.72), 4326)::geography);

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids values ('lilia', send_place('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 'Sit at the bar'));
select is(send_place('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 'Get the mafaldini'), (select id from ids where name = 'lilia'), 'sending again updates the same send');
select throws_ok($$ select send_place('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d1', null) $$, 'P0001', 'not connected', 'only to people you''re connected to');
select throws_ok($$ select send_place('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', null) $$, 'P0001', 'send it to a friend', 'not to yourself');
insert into ids values ('bench', send_place('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d2', null));

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select is((select count(*)::int from my_sends() where not from_me), 2, 'Mo sees what Jess sent him');
select is((select message from my_sends() where id = (select id from ids where name = 'lilia')), 'Get the mafaldini', 'with her note');
select is((select other_name from my_sends() where id = (select id from ids where name = 'lilia')), 'Jess', 'and who sent it');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select lives_ok($$ select respond_send((select id from ids where name = 'lilia'), false) $$, 'Pat trying to answer does nothing');
select is((select count(*)::int from my_sends()), 0, 'Pat sees none of it');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select respond_send((select id from ids where name = 'lilia'), true);
select is((select status::text from my_sends() where id = (select id from ids where name = 'lilia')), 'accepted', 'Mo says add it to my list');

-- Mo goes: a score completes it, and Jess sees the score. A Just me visit completes nothing.
reset role;
insert into visits (user_id, place_id, score) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 9);
insert into visits (user_id, place_id, score, only_me) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d2', 8, true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select is((select score from my_sends() where id = (select id from ids where name = 'lilia')), 9.0, 'Jess sees Mo went: 9');
select is((select status::text from my_sends() where id = (select id from ids where name = 'bench')), 'open', 'a Just me visit completes nothing');

-- A block hides it all.
reset role;
insert into blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select is((select count(*)::int from my_sends()), 0, 'after a block, nothing shows');

reset role;
select set_config('role', 'anon', true);
select throws_ok($$ select * from my_sends() $$, '42501', null, 'signed out, nothing');

select * from finish();
rollback;
