-- A directory of places worth remembering (Robert, Dec 2, 2026: "remove all non essential
-- places... probably not hardware stores or random category places. Clean up the search engine
-- and decrease the amount of places that pop up after the user presses and holds the map").
--
-- Nothing is deleted: every directory place gets a tier, and what people see reads it.
--   0 hidden   errands and services (hardware, phone stores, pharmacies, salons, groceries,
--              bodegas, liquor), playgrounds and ball fields, generic names ("Halal cart",
--              "Deli"), and borderline places with no sign of life
--   1 chain    big brands (Target, Dunkin', Subway, T-Mobile, Sephora, H&M): found by name in
--              search, never offered on press and hold or in "ramen near me" browsing
--   2 shown    what people go out for
--   3 notable  shown, with a sign of life (its own website or Instagram, or someone saved it):
--              offered first when you press and hold from further out
-- Borderline ('maybe') places are shown only with a sign of life: a gallery, boutique, florist,
-- wine shop, food truck or deli with its own website or Instagram. The enrichment pipeline
-- (scripts/enrich) can promote places later by calling private.retier_pois().
-- Search by name still finds a hidden place on a prefix match, last, so a person typing "Home
-- Depot" isn't told it doesn't exist. Places already on someone's map are never hidden.

alter table public.pois add column if not exists tier smallint not null default 2;

create or replace function private.poi_class(p_category text, p_kind text, p_detail text) returns text
language sql immutable as $$
  select case
    -- Errands and services: nobody keeps a journal of these.
    when p_kind = 'shop' then case when p_detail in ('Gift','Arts and crafts','Antique','Department','Shopping mall','Hobby','Pop-Up',
      'Stationery','Specialty food','Board','Auction house','Toy','Video games','Furniture and home','Housewares','Cosmetics',
      'Perfume','Leather goods','Kitchen supply','Souvenir','Design studio','Outdoor supply','Sporting goods retail','Bicycle') then 'maybe' else 'hide' end
    -- Clothing, shoes and boutiques stay, known or not (Robert, Dec 2, 2026).
    when p_kind = 'clothes' then case
      when p_detail in ('Boutique','Vintage and thrift','Clothing','Women''s','Men''s','Fashion accessories','Fashion retail','Shoe',
        'Antique','Lingerie','Children''s clothing') then 'keep'
      when p_detail in ('Jewelry','Watch','Bridal','Cosmetics') then 'maybe'
      else 'hide' end
    when p_kind = 'bodega' then case when p_detail = 'Specialty food' then 'maybe' else 'hide' end
    when p_kind = 'grocery' then case when p_detail in ('Specialty food','Imported food','Herbs and spices','Dairy','Coffee roaster','Market') then 'maybe' else 'hide' end
    when p_kind = 'liquor' then case when p_detail = 'Wine shop' then 'maybe' else 'hide' end
    when p_kind = 'butcher' then case when p_detail in ('Butcher','Meat and seafood') then 'maybe' else 'hide' end
    when p_kind in ('flowers','plants') then 'maybe'
    when p_kind = 'market' then case when p_detail in ('Grocery','Supermarket') then 'hide' else 'keep' end
    when p_kind = 'records' then case when p_detail = 'Music school' then 'hide' else 'keep' end
    -- Food: delis, carts and fast food only when they're known; the rest is what people go out for.
    when p_kind = 'deli' then case when p_detail = 'Sandwiches' then 'keep' else 'maybe' end
    when p_kind = 'street' then 'maybe'
    when p_category = 'food' and p_detail in ('Caterer','Fast food','Buffet') then 'maybe'
    when p_category = 'coffee' and p_detail in ('Convenience','Deli') then 'maybe'
    -- Outdoors: real parks, not ball fields, bus stops and buildings.
    when p_kind = 'playground' then 'hide'
    when p_kind = 'park' and p_detail in ('Baseball field','Basketball court','Road','Bus station','Apartment or condo','Neighborhood') then 'hide'
    when p_kind = 'park' and p_detail in ('Other great outdoors','Plaza','Pedestrian plaza') then 'maybe'
    when p_kind = 'rooftop' and p_detail = 'Apartment or condo' then 'hide'
    when p_kind = 'monument' and p_detail in ('Memorial site','Historic and protected site') then 'maybe'
    when p_kind = 'gallery' then 'maybe'
    when p_kind = 'theater' and p_detail in ('College theater','Dance studio') then 'hide'
    when p_category = 'bar' and p_detail = 'Event space' then 'maybe'
    else 'keep'
  end
$$;

-- Fast food and convenience chains (search_name). Beloved NYC chains (Shake Shack, Joe's Pizza,
-- Van Leeuwen, Blue Bottle, Levain, Nathan's) stay shown: people do keep those.
create or replace function private.mass_chain(p_name text) returns boolean
language sql immutable as $$
  select p_name = any (array[
    'dunkin''','dunkin','dunkin donuts','starbucks','subway','subway sandwiches','mcdonald''s','baskin-robbins',
    'popeyes louisiana kitchen','popeyes','burger king','chipotle mexican grill','chipotle','domino''s pizza','domino''s',
    'taco bell','crown fried chicken','papa john''s pizza','papa john''s','blimpie','kennedy fried chicken',
    'kennedy fried chicken & pizza','wendy''s','wingstop','kfc','pizza hut','auntie anne''s','little caesars pizza',
    'little caesars','ihop','jersey mike''s subs','chick-fil-a','white castle','five guys','panera bread','panda express',
    'cold stone creamery','checkers','sarku japan','charleys cheesesteaks','red mango','cinnabon','soup man','7-eleven',
    'haagen-dazs','golden krust caribbean restaurant','pret a manger','au bon pain','potbelly sandwich shop','qdoba mexican eats',
    'dairy queen','applebee''s','applebee''s grill + bar','olive garden','olive garden italian restaurant','red lobster',
    'tgi fridays','chili''s','chili''s grill & bar','buffalo wild wings','carvel','carvel ice cream','mister softee',
    'quiznos','arby''s','sbarro','jamba','jamba juice','tim hortons','krispy kreme','dunkin'' donuts'])
$$;

-- New York's own chains that people go out for, and keep (search_name). Anything else with a
-- dozen or more locations is a chain: found by name, never offered on press and hold ("certainly
-- not the East Village Target", Robert, Dec 2, 2026).
create or replace function private.nyc_favorite(p_name text) returns boolean
language sql immutable as $$
  select p_name = any (array[
    'shake shack','joe''s pizza','van leeuwen ice cream','van leeuwen','blue bottle coffee','joe coffee company','joe coffee',
    'levain bakery','xi''an famous foods','nathan''s famous','la colombe coffee roasters','la colombe','stumptown coffee roasters',
    'partners coffee','cafe grumpy','café grumpy','devocion','devoción','birch coffee','think coffee','ralph''s coffee',
    'black seed bagels','ess-a-bagel','tompkins square bagels','russ & daughters','magnolia bakery','dominique ansel bakery',
    'mah-ze-dahr bakery','breads bakery','l''industrie pizzeria','prince street pizza','mamoun''s falafel','los tacos no. 1',
    'los tacos no.1','superiority burger','two hands','ample hills creamery','morgenstern''s finest ice cream','big gay ice cream',
    'taiyaki nyc','milk bar','davey''s ice cream','sey coffee','abraco','abraço','dun-well doughnuts','doughnut plant',
    'fan-fan doughnuts','jacob''s pickles','katz''s delicatessen','2 bros. pizza','2 bros pizza','artichoke basille''s pizza',
    'joe''s shanghai','vanessa''s dumpling house','spicy village','veselka','the halal guys','halal guys','raku',
    'win son bakery','librae bakery','supermoon bakehouse','lucali','scarr''s pizza','mama''s too','paulie gee''s',
    'bluestone lane','caffe reggio','ferrara bakery','economy candy','strand book store','mcnally jackson books',
    'books are magic','housing works bookstore cafe','the strand','10 below ice cream','cha cha matcha','kettl',
    'por que no?','dos toros taqueria','wu''s wonton king','nom wah tea parlor','sullivan street bakery','balthazar',
    'grimaldi''s pizzeria','juliana''s','juliana''s pizza','di fara pizza','totonno''s','patsy''s pizzeria'])
$$;

-- Names that say what a thing is, not which one it is.
create or replace function private.generic_name(p_name text) returns boolean
language sql immutable as $$
  select p_name = any (array['playground','halal cart','halal food cart','halal food','coffee cart','fruit stand','fruit cart',
    'breakfast cart','food cart','food truck','hot dog cart','deli','gourmet deli','bodega','newsstand','deli & grocery',
    'deli grocery','grocery','candy store','mini market','99 cent store','dollar store','paint nite','pizza','chinese food',
    'chinese restaurant','restaurant','bar','cafe','coffee shop','park','garden','community garden'])
$$;

create or replace function private.retier_pois() returns int
language plpgsql set search_path = private, public, extensions as $$
declare changed int;
begin
  -- Chains: a name at a dozen or more addresses (eight for shops), unless New York loves it. A
  -- brand at 60+ shop addresses (Wolverine, Vans, Sperry, Bose) is a stockist list, not stores:
  -- hidden outright.
  with chains as (
    select search_name, count(*) n, bool_or(category = 'shop') shop from public.pois where not closed
    group by search_name having count(*) >= 8
  ),
  shop_chains as (select search_name, n from chains where shop),
  big_chains as (select search_name from chains where n >= 12 and not private.nyc_favorite(search_name)),
  t as (
    select d.id,
      case
        when exists (select 1 from public.places pl where pl.poi_id = d.id) then 3
        when private.generic_name(d.search_name) then 0
        when private.mass_chain(d.search_name) then 1
        when d.category = 'shop' and d.search_name in (select search_name from shop_chains where n >= 60) then 0
        when d.category = 'shop' and d.search_name in (select search_name from shop_chains)
             and not private.nyc_favorite(d.search_name) then
          case when private.poi_class(d.category::text, d.kind, d.detail) = 'hide' then 0 else 1 end
        when d.search_name in (select search_name from big_chains) then
          case when private.poi_class(d.category::text, d.kind, d.detail) = 'hide' then 0 else 1 end
        else case private.poi_class(d.category::text, d.kind, d.detail)
          when 'hide' then 0
          when 'maybe' then case when private.real_website(d.website) is not null or d.instagram is not null then 2 else 0 end
          else case when private.real_website(d.website) is not null or d.instagram is not null then 3 else 2 end
        end
      end as tier
    from public.pois d
  )
  update public.pois d set tier = t.tier from t where t.id = d.id and d.tier is distinct from t.tier;
  get diagnostics changed = row_count;
  return changed;
end $$;
revoke execute on function private.retier_pois() from public;

select private.retier_pois();
create index if not exists pois_shown_location_idx on public.pois using gist (location) where tier >= 2 and not closed;
analyze public.pois;

-- A place someone saves is worth remembering, whatever its category.
create or replace function private.promote_saved_poi() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.poi_id is not null then
    update public.pois set tier = 3 where id = new.poi_id and tier < 3;
  end if;
  return new;
end $$;
drop trigger if exists places_promote_poi on public.places;
create trigger places_promote_poi after insert or update of poi_id on public.places
  for each row execute function private.promote_saved_poi();

-- Press and hold. `radius_m` now follows the zoom (the app sends about a fingertip's width in
-- meters: ~30 m at street level, ~150 m from a few blocks up). Only shown places; from further
-- out the notable ones come first, so a hold near a corner offers the places people go to, not
-- the nearest of twenty. At most 6. Returns each row's tier so the app can keep that order.
drop function if exists public.nearby_pois(double precision, double precision, int);
create function public.nearby_pois(p_lat double precision, p_lng double precision, radius_m int default 30)
returns table (id text, place_id uuid, name text, category place_category, kind text, lat double precision, lng double precision,
               address text, distance_m double precision, tier smallint)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  here geography := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  reach int := least(greatest(coalesce(radius_m, 30), 20), 250);
  -- ~100 ft at street level, or ~260 ft when fewer than three places are that close.
  r int := case when (select count(*) from pois d where d.tier >= 2 and not d.closed and st_dwithin(d.location, here, reach)) >= 3
                then reach else greatest(reach, 80) end;
  far boolean := reach > 40;
begin
  return query
    with known as (
      select p.id::text as id, p.id as place_id, p.name, p.category, p.kind,
             st_y(p.location::geometry) as lat, st_x(p.location::geometry) as lng,
             p.address, st_distance(p.location, here) as distance_m, p.poi_id
      from places p
      where p.merged_into is null and st_dwithin(p.location, here, r)
        and auth.uid() is not null and private.place_visible(auth.uid(), p.id)
    ),
    directory as (
      select d.id, null::uuid, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry),
             d.address, st_distance(d.location, here), d.tier
      from pois d
      where d.tier >= 2 and not d.closed and st_dwithin(d.location, here, r)
        and not exists (select 1 from known k where k.poi_id = d.id or lower(k.name) = lower(d.name))
    )
    select x.* from (
      select k.id, k.place_id, k.name, k.category, k.kind, k.lat, k.lng, k.address, k.distance_m, 3::smallint as tier from known k
      union all
      select * from directory
    ) x
    order by case when far then x.tier else 0 end desc, x.distance_m
    limit 6;
end $$;
revoke execute on function public.nearby_pois(double precision, double precision, int) from public;
grant execute on function public.nearby_pois(double precision, double precision, int) to anon, authenticated;

-- Browsing nearby ("pizza near me", the planner): shown places only.
create or replace function public.pois_near(p_lat double precision, p_lng double precision, p_category place_category default null,
  p_radius_m integer default 800, p_limit integer default 15, p_kind text default null)
returns table(id text, name text, category place_category, kind text, lat double precision, lng double precision, address text, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g)
  select d.id, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here
  where d.tier >= 2 and not d.closed
    and st_dwithin(d.location, here.g, least(p_radius_m, 3000))
    and (p_category is null or d.category = p_category)
    and (p_kind is null or d.kind = p_kind)
  order by st_distance(d.location, here.g)
  limit least(p_limit, 30);
$$;

-- Search by name: chains too; a hidden place only on a prefix match, and last.
create or replace function public.search_pois(p_q text, p_lat double precision, p_lng double precision, p_limit integer default 12)
returns table(id text, name text, category place_category, kind text, lat double precision, lng double precision, address text, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select private.fold(trim(p_q)) as t)
  select d.id, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here, q
  where length(q.t) >= 3 and not d.closed and (d.search_name like '%' || q.t || '%' or q.t <% d.search_name)
    and (d.tier >= 1 or d.search_name like q.t || '%')
  order by
    (d.search_name like q.t || '%') desc,
    (d.tier >= 1) desc,
    (d.search_name like '%' || q.t || '%') desc,
    d.tier >= 3 desc,
    round((q.t <<-> d.search_name)::numeric, 1),
    st_distance(d.location, here.g)
  limit least(p_limit, 25);
$$;

-- City search. Browsing by what it is ("ramen east village open late"): shown places, notable
-- first among equals. Typing a name: chains too, and a hidden place on a prefix match, last.
create or replace function public.search_directory(p_lat double precision, p_lng double precision, p_text text default null,
  p_details text[] default null, p_words text[] default null, p_category text default null, p_radius_m integer default 3000,
  p_limit integer default 25)
returns table(id text, name text, category place_category, kind text, lat double precision, lng double precision, address text,
  distance_m double precision, detail text, hours text, outdoor text)
language sql stable security definer set search_path = public, extensions, private as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (
    select private.fold(trim(coalesce(p_text, ''))) t,
           -- The words as one whole-word pattern, regex characters escaped.
           (select '(^| )(' || string_agg(regexp_replace(private.fold(w), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g'), '|') || ')( |$)'
              from unnest(coalesce(p_words, '{}')) w where length(trim(w)) > 0) rx
  ),
  hits as (
    select d.*, st_distance(d.location, here.g) dist
    from pois d, here, q
    where not d.closed
      and (d.tier >= 2
           or (length(q.t) >= 3 and d.tier = 1)
           or (length(q.t) >= 3 and d.search_name like q.t || '%'))
      and st_dwithin(d.location, here.g, least(greatest(p_radius_m, 100), 15000))
      and (p_category is null or d.category::text = p_category
           or (p_details is not null and d.detail = any(p_details)))
      and (p_details is null and p_words is null
           or d.detail = any(coalesce(p_details, '{}'))
           or (q.rx is not null and d.search_name ~ q.rx))
      and (length(q.t) < 3 or d.search_name like '%' || q.t || '%' or q.t <% d.search_name)
    order by (length(q.t) >= 3 and d.search_name like q.t || '%') desc, (d.tier >= 2) desc,
             st_distance(d.location, here.g) * case when d.tier >= 3 then 0.6 else 1 end
    limit least(p_limit, 40)
  )
  select h.id, h.name, h.category, h.kind, st_y(h.location::geometry), st_x(h.location::geometry), h.address, h.dist,
         h.detail, o.hours, o.outdoor
  from hits h
  left join lateral (
    select op.hours, op.outdoor from osm_places op
    where st_dwithin(op.location, h.location, 80) and similarity(op.search_name, h.search_name) > 0.4
    order by similarity(op.search_name, h.search_name) desc limit 1
  ) o on true
  order by (length((select t from q)) >= 3 and h.search_name like (select t from q) || '%') desc, (h.tier >= 2) desc,
           h.dist * case when h.tier >= 3 then 0.6 else 1 end;
$$;
