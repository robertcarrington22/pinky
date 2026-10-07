-- Temporary loader for scripts/neighborhoods/upload.py. Not a migration: run each step
-- by hand (SQL editor or MCP), and always run step 3.
--
-- 1. Setup. Replace :hash with the output of `python scripts/neighborhoods/upload.py secret`.
create table private.neighborhoods_stage (nta_code text primary key, name text, borough text, geom geography);
create table private.loader_secret (hash text not null);
insert into private.loader_secret values (':hash');

create function public.load_neighborhoods(secret text, rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions, private as $$
declare n int;
begin
  if not exists (select 1 from private.loader_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  insert into private.neighborhoods_stage
    select r->>0, r->>1, r->>2, st_multi(st_setsrid(st_geomfromgeojson(r->3), 4326))::geography
    from jsonb_array_elements(rows) r
  on conflict (nta_code) do update set name = excluded.name, borough = excluded.borough, geom = excluded.geom;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.load_neighborhoods(text, jsonb) from public, authenticated;
grant execute on function public.load_neighborhoods(text, jsonb) to anon;

-- 2. After `python scripts/neighborhoods/upload.py upload`: merge, drop names that no
--    longer exist (unless a place still points at them), and re-tag places.
insert into neighborhoods (nta_code, name, borough, geom)
select nta_code, name, borough, geom from private.neighborhoods_stage
on conflict (nta_code) do update set name = excluded.name, borough = excluded.borough, geom = excluded.geom;

delete from neighborhoods n
where not exists (select 1 from private.neighborhoods_stage s where s.nta_code = n.nta_code)
  and not exists (select 1 from places p where p.neighborhood_id = n.id);

update places p set location = p.location;  -- fires places_set_neighborhood

-- 3. Teardown.
drop function public.load_neighborhoods(text, jsonb);
drop table private.loader_secret;
drop table private.neighborhoods_stage;
