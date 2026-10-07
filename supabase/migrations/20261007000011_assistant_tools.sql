-- Helpers for the pocket assistant (supabase/functions/assistant). Called with the
-- service role from the edge function only.

-- Places near a point, optionally one category ("coffee near Greenpoint").
create function public.pois_near(p_lat double precision, p_lng double precision, p_category place_category default null,
                                 p_radius_m int default 800, p_limit int default 15)
returns table (id text, name text, category place_category, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g)
  select d.id, d.name, d.category, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here
  where st_dwithin(d.location, here.g, least(p_radius_m, 3000))
    and (p_category is null or d.category = p_category)
  order by st_distance(d.location, here.g)
  limit least(p_limit, 30);
$$;

-- "Greenpoint" / "bed stuy" -> the neighborhood and a point inside it.
create function public.find_neighborhood(p_name text)
returns table (name text, borough text, lat double precision, lng double precision)
language sql stable security definer set search_path = public, extensions as $$
  select n.name, n.borough, st_y(st_pointonsurface(n.geom::geometry)), st_x(st_pointonsurface(n.geom::geometry))
  from neighborhoods n
  where private.fold(n.name) like '%' || private.fold(trim(p_name)) || '%'
     or similarity(private.fold(n.name), private.fold(trim(p_name))) > 0.4
  order by similarity(private.fold(n.name), private.fold(trim(p_name))) desc
  limit 3;
$$;

-- Simple abuse guard while the demo has no sign-in: N assistant calls per client per hour.
create table private.assistant_calls (client text not null, at timestamptz not null default now());
create index assistant_calls_client_at_idx on private.assistant_calls (client, at desc);

create function public.assistant_allow(p_client text, p_per_hour int default 30) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  delete from private.assistant_calls where at < now() - interval '1 day';
  select count(*) into n from private.assistant_calls where client = p_client and at > now() - interval '1 hour';
  if n >= p_per_hour then return false; end if;
  insert into private.assistant_calls (client) values (p_client);
  return true;
end $$;

revoke execute on function public.pois_near(double precision, double precision, place_category, int, int) from public, anon, authenticated;
revoke execute on function public.find_neighborhood(text) from public, anon, authenticated;
revoke execute on function public.assistant_allow(text, int) from public, anon, authenticated;
grant execute on function public.pois_near(double precision, double precision, place_category, int, int) to service_role;
grant execute on function public.find_neighborhood(text) to service_role;
grant execute on function public.assistant_allow(text, int) to service_role;
grant execute on function public.search_pois(text, double precision, double precision, int) to service_role;
grant execute on function private.fold(text) to service_role;
grant usage on schema private to service_role;
