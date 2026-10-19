-- pgTAP: invite links (20261019230040_invites.sql). An invite makes friends both ways, once,
-- only for a signed-in person who isn't the inviter, never across a block, never after 30 days.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'jess@inv.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'mo@inv.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'pat@inv.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'sam@inv.test');
insert into profiles (id, handle, display_name, follow_approval) values
  ('00000000-0000-0000-0000-0000000000a1', 'jess_inv', 'Jess', true),
  ('00000000-0000-0000-0000-0000000000a2', 'mo_inv', 'Mo', true),
  ('00000000-0000-0000-0000-0000000000a3', 'pat_inv', 'Pat', true),
  ('00000000-0000-0000-0000-0000000000a4', 'sam_inv', 'Sam', true);
insert into places (id, name, category, location, created_by) values
  ('00000000-0000-0000-0000-0000000000b1', 'jess inv spot', 'food', st_setsrid(st_makepoint(-73.95, 40.71), 4326)::geography, '00000000-0000-0000-0000-0000000000a1');
insert into visits (user_id, place_id, score) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 9);

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;
create temp table codes (name text primary key, code text);
grant all on codes to authenticated;

-- Jess makes two invites.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into codes values ('one', create_invite()), ('two', create_invite()), ('old', create_invite());
select is((select length(code) from codes where name = 'one'), 12, 'an invite code is 12 characters');
select isnt((select code from codes where name = 'one'), (select code from codes where name = 'two'), 'every share gets a fresh code');
select throws_ok($$ select count(*) from private.invites $$, '42501', null, 'nobody reads the invites table directly');
select is((select count(*)::int from accept_invite((select code from codes where name = 'one'))), 0, 'your own invite does nothing');

-- Mo opens it: he sees who sent it, and nothing has changed yet.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select is((select display_name from invite_preview((select code from codes where name = 'one'))), 'Jess', 'the preview says who invited you');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-0000000000a1'), 0, 'before saying yes, Mo can''t see Jess''s map');
select is((select handle from accept_invite((select code from codes where name = 'one'))), 'jess_inv', 'Mo says yes');
select is((select count(*)::int from follows where status = 'accepted'
           and '00000000-0000-0000-0000-0000000000a1' in (follower_id, followee_id)
           and '00000000-0000-0000-0000-0000000000a2' in (follower_id, followee_id)), 2, 'friends both ways, no approval needed');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-0000000000a1'), 1, 'Mo sees Jess''s map right away');
select is((select count(*)::int from accept_invite((select code from codes where name = 'one'))), 1, 'saying yes twice is harmless');

-- A spent code doesn't work for anyone else.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from invite_preview((select code from codes where name = 'one'))), 0, 'a used invite shows nobody to Pat');
select is((select count(*)::int from accept_invite((select code from codes where name = 'one'))), 0, 'and does nothing for Pat');
select is((select count(*)::int from accept_invite('not-a-real-c')), 0, 'a made-up code does nothing');

-- Never across a block.
reset role;
insert into blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from accept_invite((select code from codes where name = 'two'))), 0, 'a block stops an invite');

-- Not after 30 days.
reset role;
update private.invites set created_at = now() - interval '31 days' where code = (select code from codes where name = 'old');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select is((select count(*)::int from accept_invite((select code from codes where name = 'old'))), 0, 'an old invite has expired');
select is((select count(*)::int from accept_invite((select code from codes where name = 'two'))), 1, 'Sam can still use the second one');

-- Signed out: nothing.
reset role;
select set_config('role', 'anon', true);
select throws_ok($$ select create_invite() $$, '42501', null, 'signed out, you can''t make invites');

select * from finish();
rollback;
