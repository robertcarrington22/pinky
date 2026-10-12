-- App Store readiness (Oct 13, 2026): what App Review requires of a social app with accounts.
--
--  1. Block (Guideline 1.2): blocking someone ends follows both ways, stops new follow requests
--     either way, and hides each of you from the other's people search. Only you see your blocks.
--  2. Report (Guideline 1.2): report a person (their name, picture, shared notes or photos) with
--     a reason. Reports go to private.reports for Robert to act on within 24 hours (docs/APP_STORE.md).
--  3. Delete your account (Guideline 5.1.1(v)): the `account` edge function removes your photos
--     from Storage, calls delete_user_data (below) for what doesn't cascade, then deletes the
--     auth user, which cascades to your profile, visits, notes, follows, blocks, Pinky+ and memory.
--  4. The App Review sign-in: Apple's reviewer can't read an inbox, so one listed account signs in
--     with a fixed code. The `review-login` edge function checks it against private.review_login
--     (a hash, never the code) and private.review_attempts (10 failed tries an hour).

-- 1. Blocks.
create table public.blocks (
  blocker_id uuid not null references profiles on delete cascade,
  blocked_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);
alter table public.blocks enable row level security;
-- You see who you blocked; nobody sees who blocked them. Writes go through block_user/unblock_user.
create policy blocks_read_own on public.blocks for select to authenticated using (blocker_id = auth.uid());

-- Either of the two blocked the other.
create function private.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
revoke execute on function private.blocked_between(uuid, uuid) from public, anon;
grant execute on function private.blocked_between(uuid, uuid) to authenticated; -- RLS policies call it as the user

-- can_see: a block cuts the map off even if a follow row somehow survives.
create or replace function private.can_see(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select viewer = owner
      or (exists (select 1 from follows f
                  where f.follower_id = viewer and f.followee_id = owner and f.status = 'accepted')
          and not private.blocked_between(viewer, owner));
$$;

-- People search: blocked people disappear from each other.
drop policy profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated
  using (id = auth.uid() or not private.blocked_between(auth.uid(), id));

-- No follow requests across a block.
drop policy follows_insert on follows;
create policy follows_insert on follows for insert to authenticated
  with check (follower_id = auth.uid() and status = 'pending' and not private.blocked_between(follower_id, followee_id));

create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_user is null or p_user = me then raise exception 'cannot block yourself'; end if;
  insert into blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  delete from follows where (follower_id = me and followee_id = p_user) or (follower_id = p_user and followee_id = me);
end $$;

create function public.unblock_user(p_user uuid) returns void
language sql security definer set search_path = public as $$
  delete from blocks where blocker_id = auth.uid() and blocked_id = p_user;
$$;

-- The people you blocked (profiles_read hides them from you, so this is how you find them to unblock).
create function public.my_blocks()
returns table (id uuid, handle text, display_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.handle, p.display_name
  from blocks b join profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

revoke execute on function public.block_user(uuid), public.unblock_user(uuid), public.my_blocks() from public, anon;
grant execute on function public.block_user(uuid), public.unblock_user(uuid), public.my_blocks() to authenticated;

-- 2. Reports.
create table private.reports (
  id bigserial primary key,
  reporter_id uuid references auth.users (id) on delete set null,
  reported_id uuid references auth.users (id) on delete set null,
  reported_handle text,                      -- kept if the reported account is later deleted
  reason text not null check (reason in ('spam', 'offensive', 'harassment', 'impersonation', 'other')),
  detail text check (char_length(detail) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table private.reports enable row level security;

create function public.report_user(p_user uuid, p_reason text, p_detail text default null) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_user = me then raise exception 'cannot report yourself'; end if;
  -- At most 20 reports a day from one account: enough for real use, not for flooding.
  if (select count(*) from private.reports where reporter_id = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too many reports';
  end if;
  insert into private.reports (reporter_id, reported_id, reported_handle, reason, detail)
  values (me, p_user, (select handle from profiles where id = p_user), p_reason, nullif(trim(coalesce(p_detail, '')), ''));
end $$;
revoke execute on function public.report_user(uuid, text, text) from public, anon;
grant execute on function public.report_user(uuid, text, text) to authenticated;

-- 3. Account deletion: what the auth.users cascade doesn't reach. Service role only (the
-- `account` edge function, after it checked the person's own access token).
create function public.delete_user_data(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare
  n_history int;
  n_places int;
begin
  -- No foreign key: the score history would outlive the account.
  delete from score_history where user_id = p_user;
  get diagnostics n_history = row_count;
  -- Dares you sent or got (they cascade from profiles too, but they hold places in place).
  delete from dares where from_user = p_user or to_user = p_user;
  -- Places you pinned that nobody else has (a name you typed at a spot you chose, like
  -- "the good bench" or a friend's building) go with you. Places others use stay, unsigned.
  delete from places pl
   where pl.created_by = p_user
     and not exists (select 1 from visits v where v.place_id = pl.id and v.user_id <> p_user)
     and not exists (select 1 from thoughts t where t.place_id = pl.id and t.user_id <> p_user)
     and not exists (select 1 from dares d where d.place_id = pl.id)
     and not exists (select 1 from places m where m.merged_into = pl.id);
  get diagnostics n_places = row_count;
  return jsonb_build_object('score_history', n_history, 'places', n_places);
end $$;
revoke execute on function public.delete_user_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_data(uuid) to service_role;

-- 4. The App Review sign-in.
create table private.review_login (
  email text primary key check (email = lower(email)),
  code_sha256 text not null,                 -- hex sha256 of the 6-digit code, never the code
  created_at timestamptz not null default now()
);
create table private.review_attempts (at timestamptz not null default now(), ok boolean not null);
alter table private.review_login enable row level security;
alter table private.review_attempts enable row level security;

-- For the review-login function only: is this the review email and its code? Counts every try;
-- after 10 failures in an hour it says no to everything until the hour passes.
create function public.review_login_check(p_email text, p_code text) returns boolean
language plpgsql security definer set search_path = public, private, extensions as $$
declare
  ok boolean;
begin
  if (select count(*) from private.review_attempts a where not a.ok and a.at > now() - interval '1 hour') >= 10 then
    return false;
  end if;
  ok := exists (select 1 from private.review_login r
                where r.email = lower(trim(p_email))
                  and r.code_sha256 = encode(extensions.digest(trim(p_code), 'sha256'), 'hex'));
  insert into private.review_attempts (ok) values (ok);
  delete from private.review_attempts where at < now() - interval '1 day';
  return ok;
end $$;
revoke execute on function public.review_login_check(text, text) from public, anon, authenticated;
grant execute on function public.review_login_check(text, text) to service_role;
