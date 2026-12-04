-- Plan with friends (Robert, Oct 21, 2026: "build all", proposal 3). You pick friends, Pinky
-- suggests places (on more than one of your lists, or loved by one of you and new to the
-- others), you choose a few and send the link to the group chat. Anyone with the link can vote
-- with a first name, Pinky or not (pinky.expo.app/p/?s=SLUG). The page shows the places and
-- the votes, never anyone's scores or notes: people outside Pinky can open it.

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  slug text not null unique check (slug ~ '^[a-f0-9]{12}$'),
  -- Friends you planned it with (for "send the winner"); never shown on the public page.
  friend_ids uuid[] not null default '{}',
  -- The place you picked in the end, if any.
  chosen_place_id uuid references public.places(id) on delete set null,
  created_at timestamptz not null default now()
);
create index plans_user_idx on public.plans (user_id);

create table public.plan_options (
  plan_id uuid not null references public.plans(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  position int not null default 0,
  primary key (plan_id, place_id)
);

-- A vote: one person (a key their browser or phone keeps) for one place. Names are what the
-- voter typed, at most 30 characters.
create table public.plan_votes (
  plan_id uuid not null references public.plans(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  voter_key text not null check (char_length(voter_key) between 8 and 64),
  voter_name text not null check (char_length(btrim(voter_name)) between 1 and 30),
  created_at timestamptz not null default now(),
  primary key (plan_id, place_id, voter_key)
);

alter table public.plans enable row level security;
alter table public.plan_options enable row level security;
alter table public.plan_votes enable row level security;

create policy plans_own on public.plans for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy plan_options_own on public.plan_options for all to authenticated
  using (exists (select 1 from public.plans pl where pl.id = plan_id and pl.user_id = (select auth.uid())))
  with check (exists (select 1 from public.plans pl where pl.id = plan_id and pl.user_id = (select auth.uid())));
-- Votes are written and read only through the functions below.

revoke all on public.plans, public.plan_options, public.plan_votes from anon;
revoke all on public.plan_votes from authenticated;
grant select, insert, update, delete on public.plans, public.plan_options to authenticated;

-- The plan behind a link: its title, who asked (their name only), the places and the votes.
create or replace function public.public_plan(p_slug text)
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'title', pl.title,
    'by', pr.display_name,
    'chosen', pl.chosen_place_id,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'category', p.category,
          'kind', p.kind,
          'address', p.address,
          'lat', st_y(p.location::geometry),
          'lng', st_x(p.location::geometry),
          'votes', coalesce((
            select jsonb_agg(jsonb_build_object('name', v.voter_name, 'key', left(encode(sha256(convert_to(v.voter_key, 'utf8')), 'hex'), 12)) order by v.created_at)
            from plan_votes v where v.plan_id = pl.id and v.place_id = p.id
          ), '[]'::jsonb)
        ) order by o.position)
      from plan_options o join places p on p.id = o.place_id
      where o.plan_id = pl.id
    ), '[]'::jsonb)
  )
  from plans pl join profiles pr on pr.id = pl.user_id
  where pl.slug = p_slug
$$;
revoke execute on function public.public_plan(text) from public;
grant execute on function public.public_plan(text) to anon, authenticated;

-- Vote for a place on a plan, or take the vote back. Anyone with the link; a few limits keep a
-- shared link from being flooded: 10 places per voter per plan, 400 votes per plan.
create or replace function public.vote_plan(p_slug text, p_place uuid, p_voter_key text, p_name text, p_on boolean)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare
  v_plan uuid;
begin
  select id into v_plan from plans where slug = p_slug;
  if v_plan is null or not exists (select 1 from plan_options where plan_id = v_plan and place_id = p_place) then
    return false;
  end if;
  if char_length(coalesce(p_voter_key, '')) not between 8 and 64 or char_length(btrim(coalesce(p_name, ''))) not between 1 and 30 then
    return false;
  end if;
  if not p_on then
    delete from plan_votes where plan_id = v_plan and place_id = p_place and voter_key = p_voter_key;
    return true;
  end if;
  if (select count(*) from plan_votes where plan_id = v_plan and voter_key = p_voter_key) >= 10
     or (select count(*) from plan_votes where plan_id = v_plan) >= 400 then
    return false;
  end if;
  insert into plan_votes (plan_id, place_id, voter_key, voter_name)
  values (v_plan, p_place, p_voter_key, btrim(p_name))
  on conflict (plan_id, place_id, voter_key) do update set voter_name = excluded.voter_name;
  -- One name per voter on a plan: renaming yourself renames all your votes.
  update plan_votes set voter_name = btrim(p_name) where plan_id = v_plan and voter_key = p_voter_key;
  return true;
end;
$$;
revoke execute on function public.vote_plan(text, uuid, text, text, boolean) from public;
grant execute on function public.vote_plan(text, uuid, text, text, boolean) to anon, authenticated;
