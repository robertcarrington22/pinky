-- The App Review account and its demo friend (docs/APP_STORE.md, "Demo account").
-- Run once in the Supabase SQL editor (or via the MCP); safe to run again.
--
--   appreview@example.com  "Alex Rivera" @pinky.review: the account Apple signs in with, using the
--                          fixed code in private.review_login (set separately; the code itself
--                          lives only in docs/review-account.local.md and App Store Connect).
--   demo.friend@example.com "Mo Demo" @pinky.demo: a friend Alex follows (and who follows back),
--                          so the reviewer can compare places, open a friend's map, and test
--                          block and report on someone who isn't a real person.
-- Both live on @example.com, which can't receive mail. Places are real ones from the directory.
-- Keep both accounts after launch: every update goes through review again.

do $$
declare
  alex constant uuid := 'a11ce000-0000-4000-8000-00000000a1e7';
  mo constant uuid := 'a11ce000-0000-4000-8000-0000000000d0';
  u record;
begin
  for u in select * from (values (alex, 'appreview@example.com'), (mo, 'demo.friend@example.com')) as t(id, email) loop
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, now(),
            '{"provider": "email", "providers": ["email"]}', '{}', now(), now())
    on conflict (id) do nothing;
    insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
    values (u.id, 'email', u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now())
    on conflict do nothing;
  end loop;

  insert into profiles (id, handle, display_name, color, moved_in_on)
  values (alex, 'pinky.review', 'Alex Rivera', 21, (date_trunc('month', now()) - interval '4 months')::date),
         (mo, 'pinky.demo', 'Mo Demo', 44, (date_trunc('month', now()) - interval '2 years')::date)
  on conflict (id) do nothing;

  insert into follows (follower_id, followee_id, status)
  values (alex, mo, 'accepted'), (mo, alex, 'accepted')
  on conflict do nothing;
end $$;

-- Real places from the directory (Foursquare OS Places ids), one canonical row each.
create temp table review_pins (poi text, who text, score numeric, note text, shared boolean) on commit drop;
insert into review_pins values
  ('569af0e3498ed45804d58a1c', 'alex', 9.4, 'Sit at the bar. The mafaldini with pink peppercorn, every time.', true),
  ('544fce47498e2fee8be84dd2', 'alex', 8.6, 'Skylight room is the best place to read on a Sunday.', true),
  ('4acbe67af964a52044c820e3', 'alex', 8.1, 'Pastrami on rye, tip the cutter, take the ticket seriously.', false),
  ('5afe34cc6adbf5002c00d4f7', 'alex', 9.0, 'Sunset over the bridge from the long bench.', true),
  ('511c1229e4b09afd49f4bc51', 'alex', 8.8, 'No menu. Tell them what you like and trust it.', true),
  ('45ebc982f964a52091431fe3', 'alex', 7.2, 'Fine at 1am. Not worth a line at 7pm.', false),
  ('641792e853a3735fe906edaf', 'alex', 8.3, 'The burnt broccoli salad, somehow.', true),
  ('45ed04d8f964a520a9431fe3', 'alex', 8.9, 'Red velvet donut at the counter. Cash only.', true),
  ('49df6421f964a520c4601fe3', 'alex', 6.4, 'Good coffee, too loud to work.', false),
  ('42893400f964a52052231fe3', 'alex', 9.2, 'Long Meadow on the first warm Saturday.', true),
  ('6279bc3b0a61ad65d033d4aa', 'alex', null, null, false),
  ('45d5c6e2f964a520cb421fe3', 'alex', null, null, false),
  ('569af0e3498ed45804d58a1c', 'mo', 9.7, 'Best pasta in Brooklyn and it isn''t close.', true),
  ('511c1229e4b09afd49f4bc51', 'mo', 9.1, 'Ask for something with mezcal.', true),
  ('3fd66200f964a520cdea1ee3', 'mo', 9.0, 'Piano, murals, one martini. Dress up a little.', true),
  ('599f5b84ad910e6c344c06ad', 'mo', 8.7, 'Spritz on the sidewalk at 5.', true),
  ('639b80654fa3d1570eda5564', 'mo', 8.4, 'Get the dumplings and the duck.', true),
  ('42893400f964a52052231fe3', 'mo', 8.5, null, false),
  ('40be6a00f964a520c4001fe3', 'mo', 9.3, 'Worth the trip to Midwood. Square slice.', true);

insert into places (name, category, kind, location, address, poi_id, created_by)
select p.name, p.category, p.kind, p.location, p.address, p.id,
       case when r.who = 'mo' then 'a11ce000-0000-4000-8000-0000000000d0'::uuid else 'a11ce000-0000-4000-8000-00000000a1e7'::uuid end
from (select distinct on (poi) poi, who from review_pins order by poi, who) r
join pois p on p.id = r.poi
on conflict (poi_id) do nothing;

insert into visits (user_id, place_id, status, score, name_given, first_visited_on)
select case when r.who = 'mo' then 'a11ce000-0000-4000-8000-0000000000d0'::uuid else 'a11ce000-0000-4000-8000-00000000a1e7'::uuid end,
       pl.id, case when r.score is null then 'want'::visit_status else 'been'::visit_status end, r.score, pl.name,
       case when r.score is null then null else (current_date - (row_number() over () * 6)::int) end
from review_pins r join places pl on pl.poi_id = r.poi
on conflict (user_id, place_id) do nothing;

insert into thoughts (user_id, place_id, body, shared, visited_on)
select case when r.who = 'mo' then 'a11ce000-0000-4000-8000-0000000000d0'::uuid else 'a11ce000-0000-4000-8000-00000000a1e7'::uuid end,
       pl.id, r.note, r.shared, current_date - (row_number() over () * 6)::int
from review_pins r join places pl on pl.poi_id = r.poi
where r.note is not null
  and not exists (select 1 from thoughts t where t.place_id = pl.id and t.body = r.note);
