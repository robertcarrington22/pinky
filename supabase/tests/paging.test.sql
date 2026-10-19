-- pgTAP: paged sync (migration 20261019000035_sync_paging; finding S-13 in docs/SECURITY.md).
-- Run with `supabase test db` (needs Docker). Before the fix the only reads were sync_visits /
-- sync_thoughts, one response each, which the API cuts at its row cap (default 1,000): here
-- Ben can see 1,203 of Ana's places, so his map would have lost 203 of them without a word.
-- Paged, every row comes back exactly once, no page is over 1,000, and the rules still hold.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Ana; Ben follows her; Cam is a stranger.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a1', 'ana@paging.test'),
  ('00000000-0000-0000-0000-0000000007b2', 'ben@paging.test'),
  ('00000000-0000-0000-0000-0000000007c3', 'cam@paging.test');
insert into profiles (id, handle, display_name) values
  ('00000000-0000-0000-0000-0000000007a1', 'ana_pg', 'Ana'),
  ('00000000-0000-0000-0000-0000000007b2', 'ben_pg', 'Ben'),
  ('00000000-0000-0000-0000-0000000007c3', 'cam_pg', 'Cam');
insert into follows (follower_id, followee_id, status) values
  ('00000000-0000-0000-0000-0000000007b2', '00000000-0000-0000-0000-0000000007a1', 'accepted');

-- 1,210 places for Ana: 1,203 shared, 7 Just me. A shared note on every tenth, an unshared one on every 100th.
insert into places (id, name, category, location, created_by)
select gen_random_uuid(), 'pg place ' || i, 'coffee', st_setsrid(st_makepoint(-73.95 - i * 1e-5, 40.71), 4326)::geography,
       '00000000-0000-0000-0000-0000000007a1'
from generate_series(1, 1210) i;
insert into visits (user_id, place_id, status, score, first_visited_on, only_me)
select '00000000-0000-0000-0000-0000000007a1', p.id, 'been', 7, '2026-10-15', n > 1203
from (select id, row_number() over (order by name) n from places where name like 'pg place %') p;
insert into thoughts (user_id, place_id, body, visited_on, shared)
select '00000000-0000-0000-0000-0000000007a1', v.place_id, 'note', '2026-10-15', n % 100 <> 0
from (select place_id, row_number() over (order by place_id) n from visits
      where user_id = '00000000-0000-0000-0000-0000000007a1' and not only_me) v
where n % 10 = 0;

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- Every page, the way the app reads them (data/live/sync.ts): after the last key, until a short page.
create function pg_temp.all_visits(u uuid[], n int) returns table (user_id uuid, place_id uuid, first_visited_on date, pages int)
language plpgsql as $$
declare au uuid; ap uuid; got int; k int := 0;
begin
  loop
    got := 0; k := k + 1;
    for user_id, place_id, first_visited_on in
      select p.user_id, p.place_id, p.first_visited_on from public.sync_visits_page(u, au, ap, n) p
    loop
      got := got + 1; au := user_id; ap := place_id; pages := k; return next;
    end loop;
    exit when got < n;
  end loop;
end $$;
create function pg_temp.all_thoughts(u uuid[], n int) returns table (id uuid, visited_on date)
language plpgsql as $$
declare a uuid; got int;
begin
  loop
    got := 0;
    for id, visited_on in select t.id, t.visited_on from public.sync_thoughts_page(u, a, n) t loop
      got := got + 1; a := id; return next;
    end loop;
    exit when got < n;
  end loop;
end $$;
grant execute on function pg_temp.all_visits(uuid[], int), pg_temp.all_thoughts(uuid[], int) to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-0000000007b2');
select is((select count(*)::int from sync_visits_page(array['00000000-0000-0000-0000-0000000007a1'::uuid], null, null, 5000)),
  1000, 'no page is over 1,000 rows, whatever is asked');
select is((select count(*)::int from sync_visits_page(array['00000000-0000-0000-0000-0000000007a1'::uuid])),
  500, 'a page is 500 by default');
select is((select count(*)::int from pg_temp.all_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid], 500)),
  1203, 'paged, a friend gets every one of your shared places (one response would stop at the cap)');
select is((select count(distinct place_id)::int from pg_temp.all_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid], 500)),
  1203, 'each exactly once');
select bag_eq($$ select user_id, place_id, first_visited_on from pg_temp.all_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid], 7) $$,
              $$ select user_id, place_id, first_visited_on from sync_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid]) $$,
  'pages of any size add up to the whole read, rows and dates alike');
select is((select count(*)::int from pg_temp.all_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid], 500) where first_visited_on <> '2026-10-12'),
  0, 'a friend still sees the week, never the day');
select is((select count(*)::int from pg_temp.all_thoughts(array['00000000-0000-0000-0000-0000000007a1'::uuid], 50)),
  108, 'paged notes: every shared note, none of the unshared');
select is((select count(*)::int from pg_temp.all_thoughts(array['00000000-0000-0000-0000-0000000007a1'::uuid], 50) where visited_on <> '2026-10-12'),
  0, 'and their weeks only');

select pg_temp.as_user('00000000-0000-0000-0000-0000000007a1');
select is((select count(*)::int from pg_temp.all_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid], 500)),
  1210, 'you get all of yours, Just me too');
select is((select count(*)::int from pg_temp.all_thoughts(array['00000000-0000-0000-0000-0000000007a1'::uuid], 500)),
  120, 'and all your notes');

select pg_temp.as_user('00000000-0000-0000-0000-0000000007c3');
select is((select count(*)::int from pg_temp.all_visits(array['00000000-0000-0000-0000-0000000007a1'::uuid], 500)),
  0, 'a stranger gets nothing, however they page');

reset role;
set local role anon;
select throws_ok($$ select * from sync_visits_page(array['00000000-0000-0000-0000-0000000007a1'::uuid]) $$,
  '42501', null, 'not callable signed out');
reset role;

select * from finish();
rollback;
