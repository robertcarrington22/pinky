-- Temporary loader for scripts/overture/upload_overture.py. Not a migration: run each step by
-- hand (MCP or SQL editor), and always run step 3. Fills in a website and Instagram for directory
-- places that have none, from Overture Maps (CDLA-Permissive-2.0, "Overture Maps Foundation").
--
-- 1. Setup. Replace :hash with the output of `python scripts/overture/upload_overture.py secret`.
create table private.overture_stage (name text, lat float8, lng float8, website text, instagram text, confidence real);
create table private.overture_secret (hash text not null);
insert into private.overture_secret values (':hash');

create function public.load_overture_stage(secret text, rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions, private as $$
declare n int;
begin
  if not exists (select 1 from private.overture_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  insert into private.overture_stage
    select r->>0, (r->>1)::float8, (r->>2)::float8, nullif(r->>3, ''), nullif(r->>4, ''), (r->>5)::real
    from jsonb_array_elements(rows) r;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.load_overture_stage(text, jsonb) from public, authenticated;
grant execute on function public.load_overture_stage(text, jsonb) to anon;

-- 2. Merge (after the upload): the best Overture match within 60 m with a similar name, and a
-- website whose address shares a distinctive word with the place's name (a florist's site for a
-- butcher doesn't). Tracking tags are stripped. Run merge_overture(0) to (7), a chunk per call.
-- Oct 22, 2026: 10,027 places gained a website or Instagram.
alter table private.overture_stage add column search_name text, add column location geography(point, 4326);
update private.overture_stage set search_name = private.fold(name), location = st_setsrid(st_makepoint(lng, lat), 4326)::geography;
create index overture_stage_loc on private.overture_stage using gist (location);
analyze private.overture_stage;

create or replace function private.site_fits(p_name text, p_url text) returns boolean
language sql immutable set search_path = private, public as $$
  with h as (select lower(regexp_replace(substring(p_url from '^(?:https?://)?([^/:?#]+)'), '^www\.', '')) host)
  select exists (
    select 1 from h, regexp_split_to_table(private.fold(p_name), '[^a-z0-9]+') w
    where length(w) >= 4
      and w not in ('the','and','restaurant','restaurants','cafe','caffe','pizza','pizzeria','deli','grill','bar','coffee','kitchen','food','foods','house','shop','nyc','york','new','brooklyn','queens','bronx','manhattan','market','inc','corp','llc','bakery','express','place','store','group','center')
      and position(w in replace(h.host, '-', '')) > 0
  )
$$;
create or replace function private.clean_url(p_url text) returns text
language sql immutable as $$
  select case when p_url ~* '[?&]utm_' then regexp_replace(p_url, '\?.*$', '') else p_url end
$$;
create or replace function private.merge_overture(k int) returns int
language plpgsql set search_path = private, public, extensions as $$
declare n int;
begin
  with need as (
    select d.id, d.name, d.search_name, d.location, private.real_website(d.website) is null as no_site, d.instagram is null as no_ig
    from public.pois d
    where not d.closed and abs(hashtext(d.id)) % 8 = k and (private.real_website(d.website) is null or d.instagram is null)
  ),
  best as (
    select n.id, n.no_site, n.no_ig, m.website, m.instagram
    from need n
    cross join lateral (
      select case when private.site_fits(n.name, o.website) then private.clean_url(private.real_website(o.website)) end website,
             case when o.instagram ~ '^[a-z0-9._]{1,30}$' then o.instagram end instagram
      from private.overture_stage o
      where st_dwithin(o.location, n.location, 60) and similarity(o.search_name, n.search_name) > 0.6
        and o.confidence >= 0.5
        and ((n.no_site and private.real_website(o.website) is not null) or (n.no_ig and o.instagram is not null))
      order by similarity(o.search_name, n.search_name) desc, o.confidence desc, st_distance(o.location, n.location)
      limit 1
    ) m
  )
  update public.pois d set
    website = case when b.no_site and b.website is not null then left(b.website, 300) else d.website end,
    instagram = case when b.no_ig and b.instagram is not null then b.instagram else d.instagram end
  from best b
  where b.id = d.id and ((b.no_site and b.website is not null) or (b.no_ig and b.instagram is not null));
  get diagnostics n = row_count;
  return n;
end $$;
-- select private.merge_overture(0); ... select private.merge_overture(7);
analyze pois;

-- 3. Teardown.
drop function private.merge_overture(int);
drop function private.site_fits(text, text);
drop function private.clean_url(text);
drop function public.load_overture_stage(text, jsonb);
drop table private.overture_secret;
drop table private.overture_stage;
