-- pgTAP: "Just me" means just me (migration 20261013000032_only_me_privacy). A follower sees
-- your visit and a shared note; once the place is just-me they see neither, nor its photo,
-- and the AI's note helper returns nothing. You always see your own.
-- Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e001', 'ana@onlyme.test'),
  ('00000000-0000-0000-0000-00000000e002', 'cam@onlyme.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-00000000e001', 'ana_om', 'Ana'),
  ('00000000-0000-0000-0000-00000000e002', 'cam_om', 'Cam');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001', 'accepted');

insert into places (id, name, category, location)
values ('00000000-0000-0000-0000-00000000f001', 'Only Me Bar', 'drink', st_setsrid(st_makepoint(-73.95, 40.72), 4326)::geography);
insert into visits (user_id, place_id, status, score)
values ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000f001', 'been', 9);
insert into thoughts (user_id, place_id, body, shared, photo_path)
values ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000f001', 'Corner booth.', true,
        '00000000-0000-0000-0000-00000000e001/note.jpg');

-- Cam, before: the visit and the shared note.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000e002","role":"authenticated"}';
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-00000000e001'), 1, 'a follower sees a visible visit');
select is((select count(*)::int from thoughts where user_id = '00000000-0000-0000-0000-00000000e001'), 1, 'and a note shared on it');
select ok(private.photo_visible(auth.uid(), '00000000-0000-0000-0000-00000000e001/note.jpg'), 'and its photo');
reset role;

-- Ana makes it just me.
update visits set only_me = true where user_id = '00000000-0000-0000-0000-00000000e001';

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000e002","role":"authenticated"}';
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-00000000e001'), 0, 'just me: the visit is hidden');
select is((select count(*)::int from thoughts where user_id = '00000000-0000-0000-0000-00000000e001'), 0, 'just me: the shared note is hidden too');
select ok(not private.photo_visible(auth.uid(), '00000000-0000-0000-0000-00000000e001/note.jpg'), 'just me: and its photo');
reset role;

select is(private.shared_note('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000f001'), null, 'the AI gets no note from a just-me place');

-- Ana always sees her own.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}';
select is((select count(*)::int from visits where user_id = auth.uid()), 1, 'you see your just-me visit');
select is((select count(*)::int from thoughts where user_id = auth.uid()), 1, 'and your note on it');
reset role;

select * from finish();
rollback;
