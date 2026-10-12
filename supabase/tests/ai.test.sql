-- pgTAP: what the AI may know (Pinky+ gate, friends, friend maps, edges, memory).
-- Run with `supabase test db` (needs Docker). The privacy rules under test: friends are
-- accepted follows only; only_me visits never show; notes show only when shared; the AI's
-- functions are service-role only; your memory is yours to see and clear.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- Jess follows Mo (accepted) and Pat (pending). A stranger scores places too.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'jess@ai.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'mo@ai.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'stranger@ai.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'pat@ai.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'jess_ai', 'Jess'),
  ('00000000-0000-0000-0000-0000000000b2', 'mo_ai', 'Mo Khan'),
  ('00000000-0000-0000-0000-0000000000c3', 'stranger_ai', 'Stranger'),
  ('00000000-0000-0000-0000-0000000000d4', 'pat_ai', 'Pat');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 'accepted'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d4', 'pending');

-- Two places in Williamsburg (Jess's neighborhood), two in Greenpoint next door.
create temp table pt (key text primary key, name text, lat float8, lng float8);
insert into pt values
  ('lilia', 'Lilia AI', 40.7175, -73.9524),
  ('maison', 'Maison AI', 40.7143, -73.9616),
  ('gp', 'Greenpoint Spot AI', 40.7300, -73.9545),
  ('secret', 'Secret Spot AI', 40.7310, -73.9550);
insert into places (name, category, location, neighborhood_id)
select name, 'food', st_setsrid(st_makepoint(lng, lat), 4326)::geography,
       (select id from neighborhoods n where st_intersects(n.geom, st_setsrid(st_makepoint(lng, lat), 4326)::geography) limit 1)
from pt;
create temp table pl as select pt.key, p.id from pt join places p on p.name = pt.name;

insert into visits (user_id, place_id, status, score, only_me)
select u::uuid, (select id from pl where key = k), 'been', s, coalesce(o, false)
from (values
  ('00000000-0000-0000-0000-0000000000a1', 'lilia', 9.0, null),
  ('00000000-0000-0000-0000-0000000000a1', 'maison', 7.0, null),
  ('00000000-0000-0000-0000-0000000000b2', 'lilia', 9.5, null),
  ('00000000-0000-0000-0000-0000000000b2', 'maison', 8.0, null),
  ('00000000-0000-0000-0000-0000000000b2', 'gp', 9.0, null),
  ('00000000-0000-0000-0000-0000000000b2', 'secret', 10.0, true),
  ('00000000-0000-0000-0000-0000000000c3', 'gp', 10.0, null),
  ('00000000-0000-0000-0000-0000000000d4', 'lilia', 10.0, null)
) v(u, k, s, o);
insert into thoughts (user_id, place_id, body, shared) values
  ('00000000-0000-0000-0000-0000000000b2', (select id from pl where key = 'lilia'), 'get the fritelle', true),
  ('00000000-0000-0000-0000-0000000000b2', (select id from pl where key = 'gp'), 'my secret take', false);

-- Friends: accepted follows only.
select is((select array_agg(name) from ai_friends('00000000-0000-0000-0000-0000000000a1')), array['Mo Khan'], 'ai_friends: only accepted follows');

-- Friends' places: who went, their score, shared notes only, never only_me.
select is(
  (select people->0->>'score' from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.7175, -73.9524) where name = 'Lilia AI'),
  '9.5', 'friend places: Mo''s score on Lilia');
select is(
  (select jsonb_array_length(people) from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.7175, -73.9524) where name = 'Lilia AI'),
  1, 'friend places: Pat (pending) is not counted');
select is(
  (select people->0->>'note' from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.7175, -73.9524) where name = 'Lilia AI'),
  'get the fritelle', 'friend places: a shared note shows');
select is(
  (select people->0->>'note' from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.73, -73.954) where name = 'Greenpoint Spot AI'),
  null, 'friend places: an unshared note never shows');
select is(
  (select count(*)::int from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.73, -73.954) where name = 'Secret Spot AI'),
  0, 'friend places: only_me visits never show');
select is(
  (select people->0->>'score' from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.73, -73.954) where name = 'Greenpoint Spot AI'),
  '9.0', 'friend places: the stranger''s 10 is not a friend score');
select is(
  (select your_score from ai_friend_places('00000000-0000-0000-0000-0000000000a1', 40.7175, -73.9524) where name = 'Lilia AI'),
  9.0, 'friend places: your own score rides along');

-- Enrich: the facts a pick card shows.
select is(
  ai_enrich('00000000-0000-0000-0000-0000000000a1', '[{"poi_id": null, "name": "lilia ai", "lat": 40.71752, "lng": -73.95243}]'::jsonb)->0->'yours'->>'score',
  '9.0', 'enrich: matched by name within 80 m, your score');
select is(
  jsonb_array_length(ai_enrich('00000000-0000-0000-0000-0000000000a1', '[{"poi_id": null, "name": "Lilia AI", "lat": 40.7175, "lng": -73.9524}]'::jsonb)->0->'friends'),
  1, 'enrich: only friends who went');
select is(
  ai_enrich('00000000-0000-0000-0000-0000000000a1', '[{"poi_id": null, "name": "Lilia AI", "lat": 40.75, "lng": -73.90}]'::jsonb)->0->>'place_id',
  null, 'enrich: same name far away is not the same place');

-- One friend's map, for "Saturday with Mo".
select is(jsonb_array_length(ai_friend_map('00000000-0000-0000-0000-0000000000a1', 'Mo')), 1, 'friend map: by first name');
select is(jsonb_array_length(ai_friend_map('00000000-0000-0000-0000-0000000000a1', '@mo_ai')), 1, 'friend map: by handle');
select is(
  jsonb_array_length(ai_friend_map('00000000-0000-0000-0000-0000000000a1', 'Mo')->0->'places'),
  3, 'friend map: Mo''s places without the only_me one');
select is(jsonb_array_length(ai_friend_map('00000000-0000-0000-0000-0000000000a1', 'Stranger')), 0, 'friend map: not someone you follow');
select is(jsonb_array_length(ai_friend_map('00000000-0000-0000-0000-0000000000a1', 'Pat')), 0, 'friend map: a pending follow');
select is(jsonb_array_length(ai_friend_map('00000000-0000-0000-0000-0000000000b2', 'Jess')), 0, 'friend map: Mo doesn''t follow Jess');

-- Edges: Greenpoint borders Williamsburg, and Mo's 9 is there (not his only_me 10).
select is(
  (select friend || ' ' || friend_score::text || ' ' || friend_place from ai_edges('00000000-0000-0000-0000-0000000000a1', 12) where neighborhood = 'Greenpoint'),
  'Mo Khan 9.0 Greenpoint Spot AI', 'edges: next door, with a friend''s best there');
select is(
  (select count(*)::int from ai_edges('00000000-0000-0000-0000-0000000000a1', 12) where neighborhood = 'Williamsburg'),
  0, 'edges: not where you''ve been');

-- Memory: what you told Pinky, deduped; yours to see and clear.
select is(ai_memory_add('00000000-0000-0000-0000-0000000000a1', array['vegetarian', ' Vegetarian ', 'hates long waits']), array['vegetarian', 'hates long waits'], 'memory: adds, skipping duplicates');
select is(ai_memory_add('00000000-0000-0000-0000-0000000000a1', array['VEGETARIAN']), '{}'::text[], 'memory: case-insensitive');
select is(ai_memory_get('00000000-0000-0000-0000-0000000000a1'), array['vegetarian', 'hates long waits'], 'memory: read back in order');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
set local role authenticated;
select is((select array_agg(fact) from my_ai_memory()), array['vegetarian', 'hates long waits'], 'memory: you see your own lines');
select lives_ok($$ select forget_ai_memory('Vegetarian') $$, 'memory: forget one line');
select is((select array_agg(fact) from my_ai_memory()), array['hates long waits'], 'memory: that line is gone');
select throws_ok($$ select ai_friend_map('00000000-0000-0000-0000-0000000000a1', 'Mo') $$, '42501', null, 'the AI''s functions are not callable by users');
select throws_ok($$ select ai_memory_get('00000000-0000-0000-0000-0000000000a1') $$, '42501', null, 'nor is reading anyone''s memory');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000b2", "role": "authenticated"}', true);
select is((select count(*)::int from my_ai_memory()), 0, 'memory: Mo sees none of Jess''s');
reset role;

-- The fast path's candidates: vouched places only, under the same rules.
insert into pois (id, name, category, kind, location) values
  ('fsq-ai-research', 'Research Only AI', 'food', 'restaurant', st_setsrid(st_makepoint(-73.9530, 40.7170), 4326)::geography);
select ai_facts_upsert('place:' || (select id from pl where key = 'lilia'), 'Lilia AI', '{"price_pp": 85, "booking": "reserve", "known_for": "hand-rolled pasta", "vibe": ["loud"], "hours": {"mon": [["17:00","22:30"]]}}'::jsonb);
select ai_facts_upsert('poi:fsq-ai-research', 'Research Only AI', '{"known_for": "late-night noodles", "price_pp": 25}'::jsonb);
create temp table cands as select * from ai_candidates('00000000-0000-0000-0000-0000000000a1', 40.7175, -73.9524, 3000);
select is((select friends->0->>'score' from cands where name = 'Lilia AI'), '9.5', 'candidates: a friend''s score rides along');
select is((select jsonb_array_length(friends) from cands where name = 'Lilia AI'), 1, 'candidates: only accepted follows');
select is((select facts->>'known_for' from cands where name = 'Lilia AI'), 'hand-rolled pasta', 'candidates: our checked facts ride along');
select is((select count(*)::int from cands where name = 'Secret Spot AI'), 0, 'candidates: an only_me visit vouches for nothing');
select is((select place_id from cands where name = 'Research Only AI'), null, 'candidates: a researched place nobody added yet');
select ai_facts_upsert('place:' || (select id from pl where key = 'lilia'), 'Lilia AI', '{"closed": true, "known_for": "closed"}'::jsonb);
select is((select count(*)::int from ai_candidates('00000000-0000-0000-0000-0000000000a1', 40.7175, -73.9524, 3000) where name = 'Lilia AI'), 0, 'candidates: closed for good is never a pick');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
set local role authenticated;
select throws_ok($$ select * from ai_candidates('00000000-0000-0000-0000-0000000000a1', 40.7, -73.95) $$, '42501', null, 'candidates are not callable by users');
select throws_ok($$ select * from place_facts $$, '42501', null, 'place_facts is server-only');
reset role;

-- Pinky+: three free tries, then the paywall; a failed try comes back.
select is(
  array[plus_take('00000000-0000-0000-0000-0000000000c3'), plus_take('00000000-0000-0000-0000-0000000000c3'), plus_take('00000000-0000-0000-0000-0000000000c3'), plus_take('00000000-0000-0000-0000-0000000000c3')],
  array['free', 'free', 'free', 'paywall'], 'plus: three free, then the paywall');
select plus_refund('00000000-0000-0000-0000-0000000000c3');
select is(plus_take('00000000-0000-0000-0000-0000000000c3'), 'free', 'plus: a refunded try can be used again');

select * from finish();
rollback;
