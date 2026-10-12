-- What the AI knows about your friends (Robert, Oct 12, 2026: use friends' data, distance,
-- who went and what they scored). For the assistant edge function only (service role), always
-- for one person, and always under the app's own rules: friends are people you follow who said
-- yes; their only_me visits never show; notes show only when they shared them.
--
--  * ai_friends: who you follow, with the same taste match as the Friends tab (private.taste
--    copies overlap()'s math; keep the constants in sync with *_unscored_arrivals.sql).
--  * ai_friend_places: friends' scored places around a point, best first, each with who went,
--    their scores, their shared notes, and your own visit if you have one.
--  * ai_enrich: for the AI's picks, the place on Pinky (by directory id or by name within 80 m),
--    your visit, and every friend who went with their score. The app shows these, so they come
--    from the database, never from the model.

create function private.taste(p_a uuid, p_b uuid)
returns table (in_common int, taste_match int)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  city_mean constant numeric := 7;
  mean_shrink constant numeric := 2;
  diff_scale constant numeric := 4;
  match_shrink constant numeric := 3;
  ma numeric; mb numeric; n int; d numeric;
begin
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into ma
    from visits where user_id = p_a and score is not null;
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into mb
    from visits where user_id = p_b and score is not null and not only_me;
  select count(*), coalesce(avg(abs((a.score - ma) - (b.score - mb))), 0) into n, d
    from visits a join visits b on a.place_id = b.place_id
    where a.user_id = p_a and b.user_id = p_b and a.score is not null and b.score is not null and not b.only_me;
  in_common := n;
  taste_match := case when n < 3 then null
    else round(100 * (0.5 + (greatest(0, least(1, 1 - d / diff_scale)) - 0.5) * n / (n + match_shrink))) end;
  return next;
end $$;

-- A friend's latest shared note on a place, if any.
create function private.shared_note(p_user uuid, p_place uuid)
returns text
language sql stable security definer set search_path = public as $$
  select left(t.body, 140) from thoughts t
  where t.user_id = p_user and t.place_id = p_place and t.shared and t.body <> ''
  order by t.visited_on desc, t.created_at desc limit 1
$$;

create function public.ai_friends(p_user uuid)
returns table (id uuid, name text, in_common int, taste_match int, scored int)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.display_name, t.in_common, t.taste_match,
         (select count(*)::int from visits v where v.user_id = p.id and v.score is not null and not v.only_me)
  from follows f
  join profiles p on p.id = f.followee_id
  cross join lateral private.taste(p_user, p.id) t
  where f.follower_id = p_user and f.status = 'accepted'
  order by t.taste_match desc nulls last, t.in_common desc
$$;

create function public.ai_friend_places(
  p_user uuid, p_lat double precision, p_lng double precision,
  p_radius_m int default null, p_category place_category default null, p_kind text default null,
  p_min_score numeric default null, p_limit int default 30)
returns table (place_id uuid, poi_id text, name text, category place_category, kind text, neighborhood text,
               lat double precision, lng double precision, distance_m double precision, best numeric,
               people jsonb, your_status visit_status, your_score numeric)
language sql stable security definer set search_path = public, extensions as $$
  with origin as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography as g),
  fv as (
    select v.place_id, v.user_id, v.score
    from visits v
    join follows f on f.followee_id = v.user_id and f.follower_id = p_user and f.status = 'accepted'
    where v.score is not null and not v.only_me
  )
  select pl.id, pl.poi_id, pl.name, pl.category, pl.kind, n.name,
         st_y(pl.location::geometry), st_x(pl.location::geometry),
         st_distance(pl.location, o.g),
         max(fv.score),
         jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name, 'score', fv.score,
                                      'note', private.shared_note(fv.user_id, pl.id))
                   order by fv.score desc),
         yv.status, yv.score
  from fv
  join places pl on pl.id = fv.place_id
  join profiles pr on pr.id = fv.user_id
  left join neighborhoods n on n.id = pl.neighborhood_id
  left join visits yv on yv.place_id = pl.id and yv.user_id = p_user
  cross join origin o
  where pl.merged_into is null
    and (p_radius_m is null or st_dwithin(pl.location, o.g, least(p_radius_m, 5000)))
    and (p_category is null or pl.category = p_category)
    and (p_kind is null or pl.kind = p_kind)
  group by pl.id, n.name, o.g, yv.status, yv.score
  having p_min_score is null or max(fv.score) >= p_min_score
  order by max(fv.score) desc, st_distance(pl.location, o.g)
  limit least(coalesce(p_limit, 30), 60)
$$;

-- p_picks: [{ "poi_id": "...", "name": "...", "lat": 40.7, "lng": -73.9 }, ...] in answer order.
-- The poi_id the model returns is a directory id (fsq id) or, for places already on Pinky, a place id.
create function public.ai_enrich(p_user uuid, p_picks jsonb)
returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(x.info order by x.i), '[]'::jsonb)
  from (
    select e.i,
      jsonb_build_object(
        'place_id', m.id,
        'yours', (select jsonb_build_object('status', v.status, 'score', v.score)
                  from visits v where v.user_id = p_user and v.place_id = m.id),
        'friends', coalesce((
          select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name, 'score', v.score,
                                              'note', private.shared_note(v.user_id, m.id))
                           order by v.score desc)
          from visits v
          join follows f on f.followee_id = v.user_id and f.follower_id = p_user and f.status = 'accepted'
          join profiles pr on pr.id = v.user_id
          where v.place_id = m.id and v.score is not null and not v.only_me), '[]'::jsonb)
      ) as info
    from jsonb_array_elements(p_picks) with ordinality as e(pick, i)
    left join lateral (
      select pl.id
      from places pl
      where pl.merged_into is null
        and (
          pl.id::text = e.pick->>'poi_id'
          or pl.poi_id = e.pick->>'poi_id'
          or (st_dwithin(pl.location,
                         st_setsrid(st_makepoint((e.pick->>'lng')::float8, (e.pick->>'lat')::float8), 4326)::geography, 80)
              and similarity(lower(pl.name), lower(e.pick->>'name')) > 0.3)
        )
      order by (pl.id::text = e.pick->>'poi_id' or pl.poi_id = e.pick->>'poi_id') desc,
               st_distance(pl.location, st_setsrid(st_makepoint((e.pick->>'lng')::float8, (e.pick->>'lat')::float8), 4326)::geography)
      limit 1
    ) m on true
  ) x
$$;

revoke execute on function private.taste(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.shared_note(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.ai_friends(uuid) from public, anon, authenticated;
revoke execute on function public.ai_friend_places(uuid, double precision, double precision, int, place_category, text, numeric, int) from public, anon, authenticated;
revoke execute on function public.ai_enrich(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ai_friends(uuid) to service_role;
grant execute on function public.ai_friend_places(uuid, double precision, double precision, int, place_category, text, numeric, int) to service_role;
grant execute on function public.ai_enrich(uuid, jsonb) to service_role;
