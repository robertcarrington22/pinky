-- Import from Beli: make match_pois fast enough for the phone (Dec 2, 2026).
-- The first version ran a fuzzy (trigram) search for every name and took ~3 s a name, past the
-- anon statement timeout. Most Beli names are the directory's name exactly, or its start
-- ("Dante" for "Dante NYC"), so try those first on a btree index and only fall back to the
-- fuzzy search when neither finds anything. Same inputs and outputs as 071.

create index if not exists pois_search_name_pattern_idx
  on public.pois (search_name text_pattern_ops)
  where not closed and tier >= 1;

create or replace function public.match_pois(p_rows jsonb)
returns table (i int, id text, name text, category place_category, kind text, lat double precision,
               lng double precision, address text, place_id uuid, similarity real, distance_m double precision)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  r jsonb;
  f text;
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

    -- 1. The same name, nearest first (a little further out: chains repeat across the city).
    select p.id, p.name, p.category, p.kind, p.location, p.address, 1::real sim, st_distance(p.location, g) dist into hit
      from pois p
     where p.search_name = f and not p.closed and p.tier >= 1 and st_dwithin(p.location, g, rad * 2)
     order by p.location <-> g limit 1;

    -- 2. The directory's name starts with it ("dante" -> "dante nyc"), shortest first.
    if hit.id is null then
      select p.id, p.name, p.category, p.kind, p.location, p.address, extensions.similarity(p.search_name, f) sim, st_distance(p.location, g) dist into hit
        from pois p
       where p.search_name like (replace(replace(f, '%', ''), '_', '') || ' %')
         and not p.closed and p.tier >= 1 and st_dwithin(p.location, g, rad)
       order by length(p.search_name), p.location <-> g limit 1;
    end if;

    -- 3. Close spelling (OCR slips, "&" vs "and"), most alike first.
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
