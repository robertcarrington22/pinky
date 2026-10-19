-- S-13 (docs/SECURITY.md): the API returns at most its row cap per request (Supabase default
-- 1,000), and sync_visits / sync_thoughts return everything at once, so once someone can see
-- more than that, friends' places silently go missing from their map. These are the same
-- reads, a page at a time, in key order (keyset paging: each page starts after the last key
-- of the one before, so nothing is skipped or repeated while the rows hold still).
-- Same rules as sync_visits / sync_thoughts (20261019000033): other people's dates to the
-- week, Just me and unshared notes hidden. Pages are at most 1,000 rows.
--
-- Apply with 20261019000033, before the app build that reads through them.

create function public.sync_visits_page(p_users uuid[], p_after_user uuid default null, p_after_place uuid default null, p_limit int default 500)
returns table (user_id uuid, place_id uuid, status visit_status, score numeric, visit_count int,
               first_visited_on date, updated_at timestamptz, listed_on date, checked_off_on date, only_me boolean)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as id)
  select v.user_id, v.place_id, v.status, v.score, v.visit_count,
         case when v.user_id = me.id then v.first_visited_on else private.week_of(v.first_visited_on) end,
         case when v.user_id = me.id then v.updated_at else private.week_of(v.updated_at) end,
         case when v.user_id = me.id then v.listed_on else private.week_of(v.listed_on) end,
         case when v.user_id = me.id then v.checked_off_on else private.week_of(v.checked_off_on) end,
         v.only_me
  from me
  join visits v on v.user_id = any(p_users)
  where me.id is not null
    and (v.user_id = me.id or (not v.only_me and private.can_see(me.id, v.user_id)))
    and (p_after_user is null or (v.user_id, v.place_id) > (p_after_user, coalesce(p_after_place, '00000000-0000-0000-0000-000000000000')))
  order by v.user_id, v.place_id
  limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;

create function public.sync_thoughts_page(p_users uuid[], p_after uuid default null, p_limit int default 500)
returns table (id uuid, user_id uuid, place_id uuid, visited_on date, body text, shared boolean,
               photo_path text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as id)
  select t.id, t.user_id, t.place_id,
         case when t.user_id = me.id then t.visited_on else private.week_of(t.visited_on) end,
         t.body, t.shared, t.photo_path,
         case when t.user_id = me.id then t.created_at else private.week_of(t.created_at) end
  from me
  join thoughts t on t.user_id = any(p_users)
  where me.id is not null
    and (t.user_id = me.id
         or (t.shared and private.can_see(me.id, t.user_id) and not private.place_hidden(t.user_id, t.place_id)))
    and (p_after is null or t.id > p_after)
  order by t.id
  limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;

revoke execute on function public.sync_visits_page(uuid[], uuid, uuid, int), public.sync_thoughts_page(uuid[], uuid, int) from public, anon;
grant execute on function public.sync_visits_page(uuid[], uuid, uuid, int), public.sync_thoughts_page(uuid[], uuid, int) to authenticated;
