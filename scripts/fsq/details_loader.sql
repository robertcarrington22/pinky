-- Temporary loader for scripts/fsq/upload_details.py. Not a migration: run each step by hand
-- (SQL editor or MCP), and always run step 3.
--
-- 1. Setup. Replace :hash with the output of `python scripts/fsq/upload_details.py secret`.
create table private.details_stage (id text primary key, detail text, website text, tel text, instagram text, closed boolean);
create table private.osm_stage (osm_id text primary key, name text, lat float8, lng float8, cuisine text, hours text,
                                website text, phone text, outdoor text, takeaway text, wheelchair text, vegetarian text, vegan text);
create table private.details_secret (hash text not null);
insert into private.details_secret values (':hash');

create function public.load_details_stage(secret text, which text, rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions, private as $$
declare n int;
begin
  if not exists (select 1 from private.details_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  if which = 'details' then
    insert into private.details_stage
      select r->>0, nullif(r->>1, ''), nullif(r->>2, ''), nullif(r->>3, ''), nullif(r->>4, ''), coalesce(r->>5, '') = '1'
      from jsonb_array_elements(rows) r
    on conflict (id) do nothing;
  else
    insert into private.osm_stage
      select r->>0, r->>1, (r->>2)::float8, (r->>3)::float8, nullif(r->>4, ''), nullif(r->>5, ''), nullif(r->>6, ''),
             nullif(r->>7, ''), nullif(r->>8, ''), nullif(r->>9, ''), nullif(r->>10, ''), nullif(r->>11, ''), nullif(r->>12, '')
      from jsonb_array_elements(rows) r
    on conflict (osm_id) do nothing;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.load_details_stage(text, text, jsonb) from public, authenticated;
grant execute on function public.load_details_stage(text, text, jsonb) to anon;

-- 2. Merge.
update pois d set
  detail = left(s.detail, 60),
  website = left(s.website, 300),
  tel = left(s.tel, 40),
  instagram = case when s.instagram ~ '^[a-z0-9._]{1,30}$' then s.instagram end,
  closed = coalesce(s.closed, false)
from private.details_stage s
where s.id = d.id;

insert into osm_places (osm_id, name, search_name, location, cuisine, hours, website, phone, outdoor, takeaway, wheelchair, vegetarian, vegan, fetched_on)
select osm_id, left(name, 120), private.fold(name), st_setsrid(st_makepoint(lng, lat), 4326)::geography,
       cuisine, hours, website, phone, outdoor, takeaway, wheelchair, vegetarian, vegan, current_date
from private.osm_stage
on conflict (osm_id) do update set
  name = excluded.name, search_name = excluded.search_name, location = excluded.location, cuisine = excluded.cuisine,
  hours = excluded.hours, website = excluded.website, phone = excluded.phone, outdoor = excluded.outdoor,
  takeaway = excluded.takeaway, wheelchair = excluded.wheelchair, vegetarian = excluded.vegetarian, vegan = excluded.vegan,
  fetched_on = excluded.fetched_on;
delete from osm_places o where not exists (select 1 from private.osm_stage s where s.osm_id = o.osm_id);
analyze pois;
analyze osm_places;

-- 3. Teardown.
drop function public.load_details_stage(text, text, jsonb);
drop table private.details_secret;
drop table private.details_stage;
drop table private.osm_stage;
