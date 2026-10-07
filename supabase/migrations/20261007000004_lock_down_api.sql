-- Security advisor follow-ups: helpers and triggers out of the public API; nothing for signed-out users.

create schema if not exists private;
grant usage on schema private to authenticated;

-- can_see would reveal the follow graph if callable directly; rater_eligible is internal.
alter function public.can_see(uuid, uuid) set schema private;
alter function public.rater_eligible(uuid) set schema private;
alter function public.follows_auto_accept() set schema private;
alter function public.visits_after_write() set schema private;
alter function public.places_set_neighborhood() set schema private;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.can_see(uuid, uuid) to authenticated; -- RLS policies call it as the user

-- Policies and functions that referenced can_see now resolve it in private (alter ... set schema
-- keeps the OID, so existing policies follow automatically). overlap() calls it by name:
create or replace function public.overlap(other uuid)
returns table (in_common int, taste_match int)
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  city_mean constant numeric := 7;
  mean_shrink constant numeric := 2;
  diff_scale constant numeric := 4;
  match_shrink constant numeric := 3;
  ma numeric; mb numeric; n int; d numeric;
begin
  if not private.can_see(auth.uid(), other) then raise exception 'not visible'; end if;
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into ma
    from visits where user_id = auth.uid() and status = 'been';
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into mb
    from visits where user_id = other and status = 'been' and not only_me;
  select count(*), coalesce(avg(abs((a.score - ma) - (b.score - mb))), 0) into n, d
    from visits a join visits b on a.place_id = b.place_id
    where a.user_id = auth.uid() and b.user_id = other and a.status = 'been' and b.status = 'been' and not b.only_me;
  in_common := n;
  taste_match := case when n < 3 then null
    else round(100 * (0.5 + (greatest(0, least(1, 1 - d / diff_scale)) - 0.5) * n / (n + match_shrink))) end;
  return next;
end $$;

-- The leaderboard view is read only through leaderboard() (aggregates only).
revoke all on public.leaderboard_city from public, anon, authenticated;
alter function public.leaderboard(int, place_category, int) security definer;

-- Public RPCs: signed-in users only.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.pin_place(text, place_category, double precision, double precision, smallint, text, text, uuid, text, double precision, double precision) to authenticated;
grant execute on function public.nearby_pois(double precision, double precision, int) to authenticated;
grant execute on function public.overlap(uuid) to authenticated;
grant execute on function public.leaderboard(int, place_category, int) to authenticated;
