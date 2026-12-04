-- pgTAP: quiet notifications (migration 20261021000048_notifications). A place sent to you queues
-- a notification right away unless you turned sends off; friends' activity only ever goes out
-- in the Sunday summary, and never for a Just me place.
-- Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a201', 'ana@notify.test'),
  ('00000000-0000-0000-0000-00000000a202', 'cam@notify.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-00000000a201', 'ana_nt', 'Ana'),
  ('00000000-0000-0000-0000-00000000a202', 'cam_nt', 'Cam');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-00000000a201', '00000000-0000-0000-0000-00000000a202', 'accepted'),
  ('00000000-0000-0000-0000-00000000a202', '00000000-0000-0000-0000-00000000a201', 'accepted');
insert into places (id, name, category, location) values
  ('00000000-0000-0000-0000-00000000b201', 'Loved Place', 'food', st_setsrid(st_makepoint(-73.95, 40.72), 4326)::geography);
insert into push_tokens (user_id, token, platform) values ('00000000-0000-0000-0000-00000000a201', 'ExponentPushToken[test]', 'ios');

insert into dares (from_user, to_user, place_id, message) values
  ('00000000-0000-0000-0000-00000000a202', '00000000-0000-0000-0000-00000000a201', '00000000-0000-0000-0000-00000000b201', 'Go.');
select is((select title from private.push_queue where user_id = '00000000-0000-0000-0000-00000000a201'), 'Cam sent you Loved Place', 'a send is queued right away');

insert into visits (user_id, place_id, status, score) values ('00000000-0000-0000-0000-00000000a201', '00000000-0000-0000-0000-00000000b201', 'been', 9);
insert into visits (user_id, place_id, status, listed_on, only_me) values ('00000000-0000-0000-0000-00000000a202', '00000000-0000-0000-0000-00000000b201', 'want', current_date, true);
select private.weekly_digest();
select is((select count(*)::int from private.push_queue where title = 'Your week on Pinky'), 0, 'a Just me list add never makes the summary');

update visits set only_me = false where user_id = '00000000-0000-0000-0000-00000000a202';
select private.weekly_digest();
select ok((select body from private.push_queue where title = 'Your week on Pinky') like 'Loved Place, your 9%', 'a visible one does, on Sunday');

insert into notify_prefs (user_id, sends) values ('00000000-0000-0000-0000-00000000a201', false);
delete from dares;
insert into dares (from_user, to_user, place_id) values
  ('00000000-0000-0000-0000-00000000a202', '00000000-0000-0000-0000-00000000a201', '00000000-0000-0000-0000-00000000b201');
select is((select count(*)::int from private.push_queue where title like '%sent you%'), 1, 'sends off means no more send notifications');

select * from finish();
rollback;
