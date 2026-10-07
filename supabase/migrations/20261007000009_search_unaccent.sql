-- "devocion" should find Devoción: search on an accent-free, lowercased copy of the name.

create extension if not exists unaccent with schema extensions;

create function private.fold(t text) returns text
language sql immutable parallel safe set search_path = extensions as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, t));
$$;
grant execute on function private.fold(text) to anon, authenticated;

alter table pois add column search_name text;
update pois set search_name = private.fold(name);
alter table pois alter column search_name set not null;
create index pois_search_name_trgm_idx on pois using gin (search_name gin_trgm_ops);
drop index if exists pois_name_trgm_idx;

create or replace function private.pois_fold_name() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  new.search_name := private.fold(new.name);
  return new;
end $$;
create trigger pois_fold_name before insert or update of name on pois
  for each row execute function private.pois_fold_name();

create or replace function public.search_pois(p_q text, p_lat double precision, p_lng double precision, p_limit int default 12)
returns table (id text, name text, category place_category, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select private.fold(trim(p_q)) as t)
  select d.id, d.name, d.category, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here, q
  where length(q.t) >= 2 and d.search_name like '%' || q.t || '%'
  -- Names that start with what you typed beat names that merely contain it; then nearest.
  order by (d.search_name like q.t || '%') desc, st_distance(d.location, here.g)
  limit least(p_limit, 25);
$$;
