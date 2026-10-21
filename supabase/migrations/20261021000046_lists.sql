-- Your own lists, shareable as a link (Robert, Oct 21, 2026: "build all", proposal 1). "Coffee
-- to work from", "Date spots", "When my parents visit": a title and places in order. Only you
-- read or change your lists in the app; anyone with the link (pinky.expo.app/l/?s=SLUG) gets
-- the public page through public_list, which never shows a Just me place, never a note you
-- didn't share, and no dates at all.

create table public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  -- Made on the phone (12 random hex characters); unguessable enough for a link you share.
  slug text not null unique check (slug ~ '^[a-f0-9]{12}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lists_user_idx on public.lists (user_id);

create table public.list_items (
  list_id uuid not null references public.lists(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  position int not null default 0,
  added_at timestamptz not null default now(),
  primary key (list_id, place_id)
);
create index list_items_place_idx on public.list_items (place_id);

alter table public.lists enable row level security;
alter table public.list_items enable row level security;

create policy lists_own on public.lists for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy list_items_own on public.list_items for all to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id and l.user_id = (select auth.uid())))
  with check (exists (select 1 from public.lists l where l.id = list_id and l.user_id = (select auth.uid())));

revoke all on public.lists, public.list_items from anon;
grant select, insert, update, delete on public.lists, public.list_items to authenticated;

-- The page behind a shared link. Public facts about places, plus what the owner chose to share:
-- their score where they've been, "on their list" where they haven't, and a note only if they
-- shared it (private.shared_note: never on a Just me place). Just me places are left out.
create or replace function public.public_list(p_slug text)
returns jsonb
language sql stable security definer
set search_path = public, extensions, private
as $$
  select jsonb_build_object(
    'title', l.title,
    'owner', jsonb_build_object('name', pr.display_name, 'handle', pr.handle),
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
          'name', p.name,
          'category', p.category,
          'kind', p.kind,
          'address', p.address,
          'lat', st_y(p.location::geometry),
          'lng', st_x(p.location::geometry),
          'status', v.status,
          'score', case when v.status = 'been' then v.score end,
          'note', private.shared_note(l.user_id, p.id)
        ) order by i.position, i.added_at)
      from list_items i
      join places p on p.id = i.place_id
      left join visits v on v.user_id = l.user_id and v.place_id = p.id
      where i.list_id = l.id and not coalesce(v.only_me, false)
    ), '[]'::jsonb)
  )
  from lists l
  join profiles pr on pr.id = l.user_id
  where l.slug = p_slug
$$;
revoke execute on function public.public_list(text) from public;
grant execute on function public.public_list(text) to anon, authenticated;
