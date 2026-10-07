-- Auto check-in pins a list place you visited before you've scored it:
-- status 'been' with no score yet. Want-to-go still never has a score.

alter table visits drop constraint visits_check;
alter table visits add constraint visits_score_matches_status check (status = 'been' or score is null);

-- Score history, activity and dare completion only fire once there's a score.
create or replace function private.visits_after_write() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'been' and new.score is not null
     and (tg_op = 'INSERT' or old.score is distinct from new.score) then
    insert into score_history (user_id, place_id, score) values (new.user_id, new.place_id, new.score);
    insert into activity (actor_id, kind, place_id, payload)
      values (new.user_id, case when tg_op = 'INSERT' or old.score is null then 'visit' else 'rescore' end,
              new.place_id, jsonb_build_object('score', new.score));
    update dares set status = 'completed', completed_at = now(), completion_score = new.score
      where to_user = new.user_id and place_id = new.place_id and status in ('open', 'accepted');
  end if;
  return new;
end $$;

-- Taste match ignores unscored visits.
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
    from visits where user_id = auth.uid() and score is not null;
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into mb
    from visits where user_id = other and score is not null and not only_me;
  select count(*), coalesce(avg(abs((a.score - ma) - (b.score - mb))), 0) into n, d
    from visits a join visits b on a.place_id = b.place_id
    where a.user_id = auth.uid() and b.user_id = other and a.score is not null and b.score is not null and not b.only_me;
  in_common := n;
  taste_match := case when n < 3 then null
    else round(100 * (0.5 + (greatest(0, least(1, 1 - d / diff_scale)) - 0.5) * n / (n + match_shrink))) end;
  return next;
end $$;

-- Eligibility counts scored places only.
create or replace function private.rater_eligible(uid uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select p.created_at < now() - interval '7 days'
     and (select count(*) from visits v where v.user_id = uid and v.score is not null) >= 5
     and (select count(distinct pl.neighborhood_id) from visits v join places pl on pl.id = v.place_id
          where v.user_id = uid and v.score is not null) >= 2
  from profiles p where p.id = uid;
$$;

-- Leaderboard: scored visits only (unscored rows would add raters with no opinion).
drop function public.leaderboard(int, place_category, int);
drop materialized view leaderboard_city;
create materialized view leaderboard_city as
with city as (select coalesce(avg(score), 7)::numeric c from visits where score is not null),
raters as (
  select v.user_id,
         ((sum(v.score) + 5 * (select c from city)) / (count(*) + 5)) - (select c from city) as bias
  from visits v where v.score is not null and private.rater_eligible(v.user_id)
  group by v.user_id
),
scored as (
  select v.place_id,
         sum(case when v.verified then 1 else 0.5 end * (v.score - r.bias)) as wsum,
         sum(case when v.verified then 1 else 0.5 end) as w,
         count(*) as raters
  from visits v join raters r on r.user_id = v.user_id
  where v.score is not null
  group by v.place_id
)
select s.place_id, p.neighborhood_id, p.category, s.raters,
       (s.wsum + 5 * (select c from city)) / (s.w + 5) as rank_score
from scored s join places p on p.id = s.place_id
where p.merged_into is null and s.raters >= 3;
create unique index leaderboard_city_place_idx on leaderboard_city (place_id);
create index leaderboard_city_hood_idx on leaderboard_city (neighborhood_id, rank_score desc);
revoke all on leaderboard_city from public, anon, authenticated;

create function public.leaderboard(p_neighborhood int default null, p_category place_category default null, p_limit int default 25)
returns table (place_id uuid, rank int, rank_score numeric, raters bigint)
language sql stable security definer set search_path = public, extensions as $$
  select place_id, row_number() over (order by rank_score desc)::int, rank_score, raters
  from leaderboard_city
  where (p_neighborhood is null or neighborhood_id = p_neighborhood)
    and (p_category is null or category = p_category)
    and (p_neighborhood is null or raters >= 3)
    and (p_neighborhood is not null or raters >= 5)
  order by rank_score desc
  limit p_limit;
$$;
revoke execute on function public.leaderboard(int, place_category, int) from public, anon;
grant execute on function public.leaderboard(int, place_category, int) to authenticated;
