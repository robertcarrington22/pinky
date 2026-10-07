-- Temporary loader for scripts/fsq/upload_pois.py. Not a migration: run each step by
-- hand (SQL editor or MCP), and always run step 3.
--
-- 1. Setup. Replace :hash with the output of `python scripts/fsq/upload_pois.py secret`.
create table private.pois_stage (id text primary key, name text, category text, kind text,
                                 lat double precision, lng double precision, address text);
create table private.loader_secret (hash text not null);
insert into private.loader_secret values (':hash');

create function public.load_pois(secret text, rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions, private as $$
declare n int;
begin
  if not exists (select 1 from private.loader_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  insert into private.pois_stage
    select r->>0, r->>1, r->>2, nullif(r->>3, ''), (r->>4)::float8, (r->>5)::float8, nullif(r->>6, '')
    from jsonb_array_elements(rows) r
  on conflict (id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.load_pois(text, jsonb) from public, authenticated;
grant execute on function public.load_pois(text, jsonb) to anon;

-- 2. After `python scripts/fsq/upload_pois.py upload`: merge the stage into pois.
--    Places keep their POI (and pick up its corrected category/kind); POIs no longer
--    in the extract go unless a place points at them.
insert into pois (id, name, category, kind, location, address)
select id, name, category::place_category, kind, st_setsrid(st_makepoint(lng, lat), 4326)::geography, address
from private.pois_stage
on conflict (id) do update set
  name = excluded.name, category = excluded.category, kind = excluded.kind,
  location = excluded.location, address = excluded.address;

delete from pois p
where not exists (select 1 from private.pois_stage s where s.id = p.id)
  and not exists (select 1 from places pl where pl.poi_id = p.id);

update places pl set category = d.category, kind = d.kind
from pois d where pl.poi_id = d.id and (pl.category, pl.kind) is distinct from (d.category, d.kind);

analyze pois;

-- 3. Teardown.
drop function public.load_pois(text, jsonb);
drop table private.loader_secret;
drop table private.pois_stage;
