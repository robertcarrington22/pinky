-- Pinky learns from everyone (Robert, Oct 22, 2026: "user data grows and everything about the
-- app becomes smarter and sharper"). People contribute in one optional tap each:
--   * a photo shared with everyone (thoughts.photo_public), shown on the place, without a name;
--   * what a place costs and what it's good for, after scoring (visits.price_level, good_for);
--   * "Something wrong?": closed for good, wrong hours, wrong spot (private.place_flags).
-- Every night private.refresh_insights() turns it into place_insights: price, good-for tags,
-- how many people went, photos, list adds and visits in the last two weeks (for Trending), and
-- closed reports. The rules: only aggregates of at least three people are ever shown, never a
-- Just me place, never anything finer than a week, and nothing that names a person.

-- What you contribute ------------------------------------------------------------------------

alter table public.thoughts add column photo_public boolean not null default false;
alter table public.visits add column price_level smallint check (price_level between 1 and 4);
alter table public.visits add column good_for text[] not null default '{}'
  check (good_for <@ array['dates', 'groups', 'solo', 'working', 'late', 'celebrating']::text[]);

create table private.photo_reports (
  photo_path text not null,
  reporter uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('not_the_place', 'offensive', 'person', 'other')),
  created_at timestamptz not null default now(),
  primary key (photo_path, reporter)
);

create table private.place_flags (
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('closed', 'hours', 'location', 'duplicate')),
  created_at timestamptz not null default now(),
  primary key (place_id, user_id, kind)
);

-- A public photo stops showing once two people report it (until someone looks at it).
create or replace function private.photo_hidden(p_path text) returns boolean
language sql stable security definer set search_path = public, private as $$
  select (select count(*) from private.photo_reports r where r.photo_path = p_path) >= 2
$$;

-- Can this viewer see this file as a photo shared with everyone?
create or replace function private.photo_public_visible(p_viewer uuid, p_path text) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (
    select 1 from thoughts t
    where t.photo_path = p_path
      and split_part(p_path, '/', 1) = t.user_id::text
      and t.photo_public
      and not private.place_hidden(t.user_id, t.place_id)
      and not private.blocked_between(p_viewer, t.user_id)
      and not private.photo_hidden(p_path))
$$;

drop policy photos_read_visible on storage.objects;
create policy photos_read_visible on storage.objects for select to authenticated
  using (bucket_id = 'photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or private.photo_visible(auth.uid(), name)
              or private.photo_public_visible(auth.uid(), name)));

-- Share a photo with everyone, or take it back. Only your own, and never on a Just me place.
create or replace function public.set_photo_public(p_thought uuid, p_public boolean) returns boolean
language plpgsql security definer set search_path = public, private as $$
begin
  update thoughts t set photo_public = p_public
   where t.id = p_thought and t.user_id = auth.uid() and t.photo_path is not null
     and (not p_public or not private.place_hidden(t.user_id, t.place_id));
  return found;
end $$;

-- What it costs ($ to $$$$) and what it's good for, on your own visit.
create or replace function public.set_visit_facts(p_place uuid, p_price smallint, p_good_for text[]) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update visits set price_level = p_price,
                    good_for = coalesce((select array_agg(distinct g) from unnest(p_good_for) g
                                          where g = any(array['dates', 'groups', 'solo', 'working', 'late', 'celebrating'])), '{}')
   where user_id = auth.uid() and place_id = p_place;
  return found;
end $$;

-- Your own contributions, for the app to show your choices (the sync functions stay as they are).
create or replace function public.my_contributions()
returns table(place_id uuid, price_level smallint, good_for text[], public_photo_ids uuid[])
language sql stable security definer set search_path = public as $$
  select v.place_id, v.price_level, v.good_for,
         coalesce((select array_agg(t.id) from thoughts t where t.user_id = v.user_id and t.place_id = v.place_id and t.photo_public), '{}')
    from visits v
   where v.user_id = auth.uid() and (v.price_level is not null or v.good_for <> '{}'
         or exists (select 1 from thoughts t where t.user_id = v.user_id and t.place_id = v.place_id and t.photo_public))
$$;

create or replace function public.report_photo(p_path text, p_reason text) returns boolean
language plpgsql security definer set search_path = public, private as $$
begin
  if auth.uid() is null or split_part(p_path, '/', 1) = auth.uid()::text then return false; end if;
  if (select count(*) from private.photo_reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    return false;
  end if;
  insert into private.photo_reports (photo_path, reporter, reason) values (p_path, auth.uid(), p_reason)
  on conflict (photo_path, reporter) do nothing;
  return true;
end $$;

create or replace function public.flag_place(p_place uuid, p_kind text) returns boolean
language plpgsql security definer set search_path = public, private as $$
begin
  if auth.uid() is null then return false; end if;
  if (select count(*) from private.place_flags where user_id = auth.uid() and created_at > now() - interval '1 day') >= 30 then
    return false;
  end if;
  insert into private.place_flags (place_id, user_id, kind) values (p_place, auth.uid(), p_kind)
  on conflict do nothing;
  return true;
end $$;

-- What Pinky learned, refreshed nightly --------------------------------------------------------

create table public.place_insights (
  place_id uuid primary key references public.places(id) on delete cascade,
  people int not null default 0,          -- been here (not Just me)
  price_level smallint,                   -- the most common answer, with 3+ answers
  price_votes int not null default 0,
  good_for text[] not null default '{}',  -- tags 3+ people chose, most first
  public_photos int not null default 0,
  list_adds_14d int not null default 0,
  visits_14d int not null default 0,
  closed_reports int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.place_insights enable row level security;
revoke all on public.place_insights from anon, authenticated;

create or replace function private.refresh_insights() returns int
language plpgsql security definer set search_path = public, private as $$
declare n int;
begin
  create temp table _v on commit drop as
    select place_id, user_id, status, price_level, good_for, first_visited_on, listed_on
      from visits where not coalesce(only_me, false);
  delete from place_insights;
  insert into place_insights (place_id, people, price_level, price_votes, good_for, public_photos, list_adds_14d, visits_14d, closed_reports)
  select p.place_id,
         count(*) filter (where v.status = 'been'),
         (select pl from (select price_level pl, count(*) c from _v x where x.place_id = p.place_id and x.price_level is not null
                          group by price_level order by count(*) desc, price_level limit 1) m
           where (select count(*) from _v x where x.place_id = p.place_id and x.price_level is not null) >= 3),
         count(v.price_level),
         coalesce((select array_agg(g order by c desc, g) from (
                     select g, count(*) c from _v x, unnest(x.good_for) g where x.place_id = p.place_id group by g having count(*) >= 3) gs), '{}'),
         (select count(*) from thoughts t where t.place_id = p.place_id and t.photo_public and t.photo_path is not null
             and not private.place_hidden(t.user_id, t.place_id) and not private.photo_hidden(t.photo_path)),
         count(*) filter (where v.status = 'want' and v.listed_on >= current_date - 14),
         count(*) filter (where v.status = 'been' and v.first_visited_on >= current_date - 14),
         (select count(distinct f.user_id) from private.place_flags f where f.place_id = p.place_id and f.kind = 'closed')
    from (select distinct place_id from _v
          union select distinct place_id from thoughts where photo_public
          union select distinct place_id from private.place_flags) p
    left join _v v on v.place_id = p.place_id
   group by p.place_id;
  get diagnostics n = row_count;
  return n;
end $$;

-- What anyone may read: aggregates only, each with its threshold.
create or replace function public.place_insights(p_ids uuid[])
returns table(place_id uuid, people int, price_level smallint, good_for text[], public_photos int, trending boolean, closed_reports int)
language sql stable security definer set search_path = public as $$
  select i.place_id,
         case when i.people >= 3 then i.people else 0 end,
         i.price_level,
         i.good_for,
         i.public_photos,
         (i.list_adds_14d + i.visits_14d) >= 3,
         case when i.closed_reports >= 2 then i.closed_reports else 0 end
    from place_insights i
   where i.place_id = any(p_ids)
$$;

-- Photos shared with everyone at a place, newest first, dated to the week, never named.
create or replace function public.place_photos(p_place uuid, p_limit int default 12)
returns table(photo_path text, week date)
language sql stable security definer set search_path = public, private as $$
  select t.photo_path, private.week_of(t.created_at)
    from thoughts t
   where t.place_id = p_place and t.photo_public and t.photo_path is not null
     and auth.uid() is not null
     and not private.place_hidden(t.user_id, t.place_id)
     and not private.blocked_between(auth.uid(), t.user_id)
     and not private.photo_hidden(t.photo_path)
   order by t.created_at desc
   limit least(coalesce(p_limit, 12), 30)
$$;

-- Trending on Pinky: places three or more people added or went to in the last two weeks, nearest
-- of the busiest first.
create or replace function public.trending_places(p_lat float8, p_lng float8, p_limit int default 12)
returns table(id uuid, name text, category place_category, kind text, address text, lat float8, lng float8, people int)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.name, p.category, p.kind, p.address, st_y(p.location::geometry), st_x(p.location::geometry),
         i.list_adds_14d + i.visits_14d
    from place_insights i join places p on p.id = i.place_id
   where i.list_adds_14d + i.visits_14d >= 3 and i.closed_reports < 2 and p.merged_into is null
   order by (i.list_adds_14d + i.visits_14d) desc,
            st_distance(p.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography)
   limit least(coalesce(p_limit, 12), 30)
$$;

revoke execute on function private.photo_hidden(text), private.photo_public_visible(uuid, text), private.refresh_insights() from public, anon;
grant execute on function private.photo_hidden(text), private.photo_public_visible(uuid, text) to authenticated;
revoke execute on function public.set_photo_public(uuid, boolean), public.set_visit_facts(uuid, smallint, text[]), public.my_contributions(),
  public.report_photo(text, text), public.flag_place(uuid, text), public.place_photos(uuid, int) from public, anon;
grant execute on function public.set_photo_public(uuid, boolean), public.set_visit_facts(uuid, smallint, text[]), public.my_contributions(),
  public.report_photo(text, text), public.flag_place(uuid, text), public.place_photos(uuid, int) to authenticated;
revoke execute on function public.place_insights(uuid[]), public.trending_places(float8, float8, int) from public;
grant execute on function public.place_insights(uuid[]), public.trending_places(float8, float8, int) to anon, authenticated;

-- 08:00 UTC: 4 am in New York in summer, 3 am in winter.
select cron.schedule('pinky-insights', '0 8 * * *', 'select private.refresh_insights()');
select private.refresh_insights();
