-- pgTAP: a sent place's score follows the map's rules (migration 20261020000045_send_score_privacy).
-- The sender sees the recipient's score through my_sends only while they can see the recipient's
-- map and the place isn't Just me; the raw column is never readable.
-- Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000d001', 'ana@sendscore.test'),
  ('00000000-0000-0000-0000-00000000d002', 'cam@sendscore.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-00000000d001', 'ana_ss', 'Ana'),
  ('00000000-0000-0000-0000-00000000d002', 'cam_ss', 'Cam');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000d001', 'accepted');
insert into places (id, name, category, location)
values ('00000000-0000-0000-0000-00000000c001', 'Sent Bar', 'drink', st_setsrid(st_makepoint(-73.95, 40.72), 4326)::geography);
insert into visits (user_id, place_id, status, score)
values ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001', 'been', 9);
insert into dares (from_user, to_user, place_id, status, completion_score)
values ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001', 'completed', 9);

select ok(not has_column_privilege('authenticated', 'public.dares', 'completion_score', 'SELECT'), 'the raw score column is closed');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}';
select is((select score from my_sends() where place_id = '00000000-0000-0000-0000-00000000c001'), 9.0, 'the sender sees the score when they can see the map');
reset role;

update visits set only_me = true where user_id = '00000000-0000-0000-0000-00000000d001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}';
select is((select score from my_sends() where place_id = '00000000-0000-0000-0000-00000000c001'), null, 'not once the place is Just me');
reset role;

update visits set only_me = false where user_id = '00000000-0000-0000-0000-00000000d001';
delete from follows where follower_id = '00000000-0000-0000-0000-00000000d002';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}';
select is((select score from my_sends() where place_id = '00000000-0000-0000-0000-00000000c001'), null, 'nor without following them');
reset role;

select * from finish();
rollback;
