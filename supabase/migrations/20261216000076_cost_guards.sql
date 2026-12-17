-- S-11 (docs/SECURITY.md): cost blowup. Anyone could make throwaway accounts and start a
-- 7-day unlimited Pinky+ trial straight from the API, even with Pinky+ hidden in the build,
-- and nothing capped total AI spend: assistant_allow only limits each person (30 an hour).
--
--  * private.config holds two server switches, changed only from the dashboard or SQL:
--      trial_open           the free trial can start (off until billing lands);
--      assistant_daily_cap  AI requests across everyone in the last 24 hours.
--  * plus_start_trial refuses while the trial is closed; plus_status says it isn't available.
--    Trials already started keep running.
--  * assistant_allow also says no once everyone together has used the day's cap.
-- Robert: when billing is ready, `update private.config set trial_open = true;` and set the cap
-- to what a day of AI may cost (each request is a few cents; see docs/SECURITY.md S-11).

create table private.config (
  id boolean primary key default true check (id),   -- one row
  trial_open boolean not null default false,
  assistant_daily_cap int not null default 300 check (assistant_daily_cap >= 0)
);
insert into private.config default values;
alter table private.config enable row level security;
revoke all on private.config from public, anon, authenticated;

create or replace function public.plus_status()
returns table (active boolean, active_until timestamptz, free_left int, trial_available boolean)
language sql stable security definer set search_path = public, private as $$
  select coalesce(p.active_until > now(), false),
         p.active_until,
         greatest(0, 3 - coalesce(p.free_used, 0)),
         p.trial_started_at is null and coalesce((select c.trial_open from private.config c), false)
  from (select auth.uid() as uid) me
  left join private.plus p on p.user_id = me.uid
  where me.uid is not null
$$;

create or replace function public.plus_start_trial()
returns timestamptz
language plpgsql security definer set search_path = public, private as $$
declare
  me uuid := auth.uid();
  until timestamptz;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not coalesce((select c.trial_open from private.config c), false) then
    raise exception 'trial_closed';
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

create or replace function public.assistant_allow(p_client text, p_per_hour int default 30) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  delete from private.assistant_calls where at < now() - interval '1 day';
  -- Everyone together, the last 24 hours (the table only keeps a day).
  if (select count(*) from private.assistant_calls) >= coalesce((select c.assistant_daily_cap from private.config c), 0) then
    return false;
  end if;
  select count(*) into n from private.assistant_calls where client = p_client and at > now() - interval '1 hour';
  if n >= p_per_hour then return false; end if;
  insert into private.assistant_calls (client) values (p_client);
  return true;
end $$;

-- Unchanged grants, restated: the app may ask its status and start a trial; only the
-- assistant function (service role) may take a request.
revoke execute on function public.plus_status(), public.plus_start_trial() from public, anon;
grant execute on function public.plus_status(), public.plus_start_trial() to authenticated;
revoke execute on function public.assistant_allow(text, int) from public, anon, authenticated;
grant execute on function public.assistant_allow(text, int) to service_role;
