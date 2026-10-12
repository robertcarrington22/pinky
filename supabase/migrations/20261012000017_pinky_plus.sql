-- Pinky+: the AI tools are paid, and the server enforces it (Robert, Oct 12, 2026).
--
-- What's paid: AI search (plan a night in plain words, with real prices), asking Pinky
-- anything, and the Tonight plan on Home. Everything else stays free (docs/DESIGN.md §13).
--
--  * Every account gets FREE_TRIES (3) AI requests to feel it, counted here, not on the phone.
--  * One 7-day free trial per account, started from the paywall. It stands in for the App
--    Store introductory offer until billing lands; then App Store receipts (via a webhook
--    with the service key) set active_until, and plus_start_trial goes away.
--  * The assistant edge function asks plus_take before every request: 'plus' (subscribed or
--    in trial), 'free' (a free try, now used), or 'paywall'. If the request then fails, it
--    gives the try back with plus_refund.
-- Keep FREE_TRIES in sync with FREE_PLANS in app/src/data/plus.ts.

create table private.plus (
  user_id uuid primary key references auth.users (id) on delete cascade,
  active_until timestamptz,
  trial_started_at timestamptz,
  free_used int not null default 0 check (free_used >= 0)
);
alter table private.plus enable row level security;

-- The signed-in person's Pinky+ state, for the app.
create function public.plus_status()
returns table (active boolean, active_until timestamptz, free_left int, trial_available boolean)
language sql stable security definer set search_path = public, private as $$
  select coalesce(p.active_until > now(), false),
         p.active_until,
         greatest(0, 3 - coalesce(p.free_used, 0)),
         p.trial_started_at is null
  from (select auth.uid() as uid) me
  left join private.plus p on p.user_id = me.uid
  where me.uid is not null
$$;

-- Start the 7-day trial. Once per account; a second call just returns the current end date.
create function public.plus_start_trial()
returns timestamptz
language plpgsql security definer set search_path = public, private as $$
declare
  me uuid := auth.uid();
  until timestamptz;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  insert into private.plus (user_id) values (me) on conflict (user_id) do nothing;
  update private.plus
     set trial_started_at = now(),
         active_until = greatest(coalesce(active_until, now()), now()) + interval '7 days'
   where user_id = me and trial_started_at is null
  returning active_until into until;
  if until is null then
    select active_until into until from private.plus where user_id = me;
  end if;
  return until;
end $$;

-- For the assistant function only: may this person run an AI request right now?
create function public.plus_take(p_user uuid)
returns text
language plpgsql security definer set search_path = public, private as $$
declare
  row private.plus;
begin
  insert into private.plus (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into row from private.plus where user_id = p_user for update;
  if row.active_until > now() then
    return 'plus';
  end if;
  if row.free_used < 3 then
    update private.plus set free_used = free_used + 1 where user_id = p_user;
    return 'free';
  end if;
  return 'paywall';
end $$;

-- For the assistant function only: a free try that failed (our error, not theirs) comes back.
create function public.plus_refund(p_user uuid)
returns void
language sql security definer set search_path = public, private as $$
  update private.plus set free_used = greatest(0, free_used - 1) where user_id = p_user
$$;

revoke execute on function public.plus_status() from public, anon;
revoke execute on function public.plus_start_trial() from public, anon;
revoke execute on function public.plus_take(uuid) from public, anon, authenticated;
revoke execute on function public.plus_refund(uuid) from public, anon, authenticated;
grant execute on function public.plus_status() to authenticated;
grant execute on function public.plus_start_trial() to authenticated;
grant execute on function public.plus_take(uuid) to service_role;
grant execute on function public.plus_refund(uuid) to service_role;
