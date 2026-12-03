-- Follow-up to curate_directory: Overture files some schools, offices and services under food,
-- galleries or bars (a high school as a gallery, a contractor as a garden center). Hide those by
-- what they are, whatever category they were filed under, then re-tier.

create or replace function private.poi_class(p_category text, p_kind text, p_detail text) returns text
language sql immutable as $$
  select case
    -- Filed under food or galleries but not somewhere you go out: schools, offices, services.
    when p_detail in ('Office','Education','Coworking space','Yoga','Gym','Gym and studio','Event service','Food and beverage service',
      'High school','Music school','Hair salon','Dance studio','College and university','Government building','College quad',
      'Home service','Spa','General contractor','Business service','College bookstore','Media agency','Bank','College arts building',
      'Synagogue','Church','Entertainment service','College academic building','College residence hall','Automotive repair',
      'Advertising agency','College theater','Photography studio','College rec center','College lab','Health and beauty service',
      'College cafeteria','Elementary school','Middle school','Preschool','Medical center','Hospital','Doctor''s office','Dentist',
      'Lawyer','Real estate','Insurance','Laundry','Nail salon','Barbershop','Tattoo parlor') then 'hide'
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

select private.retier_pois();
analyze public.pois;
