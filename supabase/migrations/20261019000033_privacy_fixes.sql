-- Privacy baseline before launch (system design review, Oct 19, 2026; docs/SECURITY.md).
-- Safe for builds already out: nothing here changes what the shipped app reads or writes.
-- The exact-dates fix that needs the new app build is the next migration (..._hide_exact_times).
--
--  S-01 places: who first pinned a place, and the exact second, were readable by anyone
--       signed in. The columns stay for the server (account deletion) and leave the API.
--  S-02 dares: a stranger, or someone you blocked, could dare you, and the dare then told
--       them the exact time and score when you went, even on a Just me place. Dares are now
--       between connected people only, a Just me visit completes nothing, a block clears
--       them, and their timestamps leave the API.
--  S-03 activity: the feed kept a Just me place and its score visible to followers.
--  S-04 photos: anyone who had once seen a photo's path (an ex before a block, a friend
--       before Just me) could regain access by pointing a note of their own at it. A note's
--       photo must now be in its author's folder, and photo_visible checks that too.
--  S-05 follows: the person being followed could rewrite who follows them (put anyone on
--       their follower list). Only the status is writable now.
--  Plus: sync_visits / sync_thoughts / save_thought, the read and write paths the next app
--  build uses (they show other people week-level dates only), and table hygiene.

-- A week, for anything about another person (DESIGN §3: never finer than "this week").
create function private.week_of(d date) returns date
language sql immutable parallel safe set search_path = public as $$
  select date_trunc('week', d)::date
$$;
create function private.week_of(t timestamptz) returns timestamptz
language sql immutable parallel safe set search_path = public as $$
  select date_trunc('week', t, 'UTC')
$$;
revoke execute on function private.week_of(date), private.week_of(timestamptz) from public, anon, authenticated;

-- Hygiene: PostgREST never needs these, and TRUNCATE ignores row rules.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

-- S-01. Places: everything but who made it and when.
revoke select on public.places from anon, authenticated;
grant select (id, name, category, kind, location, neighborhood_id, address, poi_id, merged_into) on public.places to authenticated;

-- S-02. Dares.
drop policy dares_insert on public.dares;
create policy dares_insert on public.dares for insert to authenticated
  with check (
    from_user = (select auth.uid()) and status = 'open'
    and (to_user is null
         or private.can_see(from_user, to_user)      -- you follow them (accepted, no block)
         or private.can_see(to_user, from_user)));   -- or they follow you
revoke select on public.dares from anon, authenticated;
grant select (id, from_user, to_user, to_phone_hash, invite_code, place_id, message, status, completion_score) on public.dares to authenticated;

create or replace function private.visits_after_write() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'been' and new.score is not null
     and (tg_op = 'INSERT' or old.score is distinct from new.score) then
    insert into score_history (user_id, place_id, score) values (new.user_id, new.place_id, new.score);
    insert into activity (actor_id, kind, place_id, payload)
      values (new.user_id, case when tg_op = 'INSERT' or old.score is null then 'visit' else 'rescore' end,
              new.place_id, jsonb_build_object('score', new.score));
    -- A Just me visit completes no dare: the dare would tell its sender you went.
    if not new.only_me then
      update dares set status = 'completed', completed_at = private.week_of(now()), completion_score = new.score
        where to_user = new.user_id and place_id = new.place_id and status in ('open', 'accepted');
    end if;
  end if;
  return new;
end $$;

create or replace function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_user is null or p_user = me then raise exception 'cannot block yourself'; end if;
  insert into blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  delete from follows where (follower_id = me and followee_id = p_user) or (follower_id = p_user and followee_id = me);
  delete from dares where (from_user = me and to_user = p_user) or (from_user = p_user and to_user = me);
end $$;

-- S-03. Activity: people you can see, minus their Just me places.
drop policy activity_read on public.activity;
create policy activity_read on public.activity for select to authenticated
  using (private.can_see((select auth.uid()), actor_id)
         and (actor_id = (select auth.uid()) or place_id is null or not private.place_hidden(actor_id, place_id)));

-- S-04. Photos belong to the note's author.
alter table public.thoughts add constraint thoughts_photo_own_folder
  check (photo_path is null or split_part(photo_path, '/', 1) = user_id::text) not valid;
alter table public.thoughts validate constraint thoughts_photo_own_folder;

create or replace function private.photo_visible(p_viewer uuid, p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from thoughts t
    where t.photo_path = p_path
      and split_part(p_path, '/', 1) = t.user_id::text
      and t.shared
      and private.can_see(p_viewer, t.user_id)
      and not private.place_hidden(t.user_id, t.place_id))
$$;

-- S-05. Follows: accepting (or un-accepting) is the only edit.
revoke update on public.follows from anon, authenticated;
grant update (status) on public.follows to authenticated;

-- The next build's sync. Same rules as the row rules on visits and thoughts; your own rows
-- exactly as stored, everyone else's dates as the Monday of their week.
create function public.sync_visits(p_users uuid[])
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
$$;

create function public.sync_thoughts(p_users uuid[])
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
  order by t.created_at
$$;

-- Write a note (new or edited) by its phone-made id. Yours only; its photo must be in your folder.
create function public.save_thought(p_id uuid, p_place uuid, p_body text, p_visited_on date, p_photo_path text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n int;
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> me::text then
    raise exception 'photo must be in your folder';
  end if;
  insert into thoughts as t (id, user_id, place_id, body, visited_on, photo_path)
  values (p_id, me, p_place, coalesce(p_body, ''), coalesce(p_visited_on, current_date), p_photo_path)
  on conflict (id) do update set body = excluded.body, visited_on = excluded.visited_on, photo_path = excluded.photo_path
    where t.user_id = me;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not your note'; end if;
end $$;

revoke execute on function public.sync_visits(uuid[]), public.sync_thoughts(uuid[]),
  public.save_thought(uuid, uuid, text, date, text) from public, anon;
grant execute on function public.sync_visits(uuid[]), public.sync_thoughts(uuid[]),
  public.save_thought(uuid, uuid, text, date, text) to authenticated;
