-- Import from Beli: two matching fixes found testing a real list (Dec 2, 2026).
-- 1. Beli lists places to eat and drink, so when several places share a name, a restaurant,
--    café or bar wins over a shop ("Russ & Daughters" the café over the grocery listing).
-- 2. Beli sometimes uses a longer name than the directory ("Cote Korean Steakhouse" is "Cote"):
--    before guessing at spellings, try the name with words dropped off the end.

create or replace function public.match_pois(p_rows jsonb)
returns table (i int, id text, name text, category place_category, kind text, lat double precision,
               lng double precision, address text, place_id uuid, similarity real, distance_m double precision)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  r jsonb;
  f text;
  short text;
  g geography;
  rad int;
  hit record;
begin
  for r in select x from jsonb_array_elements(p_rows) x limit 100 loop
    f := private.fold(left(trim(r->>'name'), 80));
    if f is null or f = '' or r->>'lat' is null or r->>'lng' is null then continue; end if;
    g := st_setsrid(st_makepoint((r->>'lng')::float8, (r->>'lat')::float8), 4326)::geography;
    rad := least(greatest(coalesce((r->>'radius_m')::int, 3000), 200), 30000);
    hit := null;

    -- 1. The same name: places to eat and drink first, then nearest.
    select p.id, p.name, p.category, p.kind, p.location, p.address, 1::real sim, st_distance(p.location, g) dist into hit
      from pois p
     where p.search_name = f and not p.closed and p.tier >= 1 and st_dwithin(p.location, g, rad * 2)
     order by (p.category in ('food', 'coffee', 'bar')) desc, p.location <-> g limit 1;

    -- 2. The directory's name starts with it ("dante" -> "dante nyc"), shortest first.
    if hit.id is null then
      select p.id, p.name, p.category, p.kind, p.location, p.address, extensions.similarity(p.search_name, f) sim, st_distance(p.location, g) dist into hit
        from pois p
       where p.search_name like (replace(replace(f, '%', ''), '_', '') || ' %')
         and not p.closed and p.tier >= 1 and st_dwithin(p.location, g, rad)
       order by (p.category in ('food', 'coffee', 'bar')) desc, length(p.search_name), p.location <-> g limit 1;
    end if;

    -- 3. It starts with the directory's name ("cote korean steakhouse" -> "cote"): drop words off
    --    the end, longest first, never below four letters, places to eat and drink only.
    short := f;
    while hit.id is null and position(' ' in short) > 0 loop
      short := regexp_replace(short, '\s+\S+$', '');
      exit when length(short) < 4;
      select p.id, p.name, p.category, p.kind, p.location, p.address, extensions.similarity(p.search_name, f) sim, st_distance(p.location, g) dist into hit
        from pois p
       where p.search_name = short and p.category in ('food', 'coffee', 'bar')
         and not p.closed and p.tier >= 1 and st_dwithin(p.location, g, rad)
       order by p.location <-> g limit 1;
    end loop;

    -- 4. Close spelling (OCR slips, "&" vs "and"), most alike first.
    if hit.id is null then
      select p.id, p.name, p.category, p.kind, p.location, p.address, extensions.similarity(p.search_name, f) sim, st_distance(p.location, g) dist into hit
        from pois p
       where p.search_name operator(extensions.%) f and not p.closed and p.tier >= 1 and st_dwithin(p.location, g, rad)
       order by extensions.similarity(p.search_name, f) desc, p.location <-> g limit 1;
    end if;

    if hit.id is null then continue; end if;
    i := (r->>'i')::int; id := hit.id; name := hit.name; category := hit.category; kind := hit.kind;
    lat := st_y(hit.location::geometry); lng := st_x(hit.location::geometry); address := hit.address;
    similarity := hit.sim; distance_m := hit.dist;
    place_id := null;
    select pl.id into place_id from places pl where pl.poi_id = hit.id and pl.merged_into is null;
    return next;
  end loop;
end $$;

revoke all on function public.match_pois(jsonb) from public;
grant execute on function public.match_pois(jsonb) to anon, authenticated;
