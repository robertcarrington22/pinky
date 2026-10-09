-- pgTAP: RLS, pin_place, nearby_pois, overlap. Run with `supabase test db` (needs Docker).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Fixtures: three people and one directory POI. Neighborhoods come from supabase/seed/neighborhoods.sql.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'jess@test'),
  ('00000000-0000-0000-0000-00000000000b', 'mo@test'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger@test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-00000000000a', 'jess', 'Jess'),
  ('00000000-0000-0000-0000-00000000000b', 'mo', 'Mo'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger', 'Stranger');
insert into pois (id, name, category, kind, location, address) values
  ('fsq-test-devocion', 'Devoción Test', 'coffee', 'coffee', st_setsrid(st_makepoint(-73.9645, 40.7163), 4326)::geography, '69 Grand St'),
  ('fsq-test-butcher', 'Meat Market Test', 'shop', 'butcher', st_setsrid(st_makepoint(-73.9600, 40.7170), 4326)::geography, null);

create function as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- Jess pins a new place exactly where she pressed.
select as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select pin_place('the good bench', 'park', 40.7146, -73.9680, 9::numeric, 'sunset spot') $$, 'pin_place creates a place');
select is((select st_y(location::geometry) from places where name = 'the good bench')::numeric(9,4), 40.7146, 'place lands on the pressed coordinate');
select is((select n.name from places p join neighborhoods n on n.id = p.neighborhood_id where p.name = 'the good bench'), 'Williamsburg', 'neighborhood assigned by polygon');
select is((select count(*)::int from thoughts), 1, 'thought saved with the pin');

-- Picking a directory POI creates (once) a canonical place linked to it.
select lives_ok($$ select pin_place('Devoción Test', 'coffee', 40.7163, -73.9645, 8::numeric, null, null, null, 'fsq-test-devocion') $$, 'pin from POI');
select is((select count(*)::int from places where poi_id = 'fsq-test-devocion'), 1, 'one canonical place per POI');
select is((select count(*)::int from nearby_pois(40.7163, -73.9645) where name = 'Devoción Test'), 1, 'nearby_pois collapses the POI into the known place');

-- Kinds ride along: from the directory when picked there, else what the app guessed.
select lives_ok($$ select pin_place('Meat Market Test', 'shop', 40.7170, -73.9600, 8::numeric, null, null, null, 'fsq-test-butcher') $$, 'pin a butcher');
select is((select kind from places where poi_id = 'fsq-test-butcher'), 'butcher', 'kind copied from the POI');
select is((select kind from places where name = 'the good bench'), null, 'no kind unless one is given');

-- Scores keep one decimal (you slide to 8.7).
select lives_ok($$ select pin_place('Decimal Test', 'food', 40.7180, -73.9580, 8.74) $$, 'pin with a decimal score');
select is((select score from visits v join places p on p.id = v.place_id where p.name = 'Decimal Test'), 8.7::numeric, 'score rounds to one decimal');

-- "Not yet" saves want-to-go with no score.
select lives_ok($$ select pin_place('Lilia', 'food', 40.7175, -73.9524, null) $$, 'want to go');
select is((select status::text from visits v join places p on p.id = v.place_id where p.name = 'Lilia'), 'want', 'status want');

-- Mo pins the same POI; Mo's visits are hidden from Jess until a follow is accepted.
select as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$ select pin_place('Devoción Test', 'coffee', 40.7163, -73.9645, 7::numeric, null, null, null, 'fsq-test-devocion') $$, 'Mo pins the same POI');
select as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-00000000000b'), 0, 'cannot see a stranger''s visits');
select is((select count(*)::int from thoughts where user_id <> auth.uid()), 0, 'never see others'' private thoughts');

insert into follows (follower_id, followee_id) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
select is((select status::text from follows), 'pending', 'approve-to-follow by default');
select throws_ok($$ select * from overlap('00000000-0000-0000-0000-00000000000b') $$, 'not visible', 'overlap needs visibility');

select as_user('00000000-0000-0000-0000-00000000000b');
update follows set status = 'accepted' where followee_id = auth.uid();
select as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from visits where user_id = '00000000-0000-0000-0000-00000000000b'), 1, 'accepted follower sees visits');
select is((select in_common from overlap('00000000-0000-0000-0000-00000000000b')), 1, 'one place in common');
select is((select taste_match from overlap('00000000-0000-0000-0000-00000000000b')), null, 'no match under 3 shared');

select * from finish();
rollback;
