-- The live backend for the app (sign-in, synced maps, photos):
--  1. Notes can carry a photo, and a photo-only note has no text.
--  2. "First visited" is set by the server when a place becomes 'been' (auto check-in
--     and rescoring a list place go through a plain update, which can't write it).
--  3. pin_place takes a client-made id for a new place, so the app never swaps ids.
--  4. A private `photos` bucket: you write under your own folder; people who can see
--     your map can read your photos (they only ever get paths from notes you shared).

-- 1. Photos on notes.
alter table thoughts add column photo_path text check (photo_path is null or char_length(photo_path) <= 200);
alter table thoughts drop constraint thoughts_body_check;
alter table thoughts add constraint thoughts_body_check
  check (char_length(body) <= 500 and (char_length(body) >= 1 or photo_path is not null));

-- 2. First visit date, server-side.
create function private.visits_first_visit() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if new.status = 'been' and new.first_visited_on is null then
    new.first_visited_on := current_date;
  end if;
  if tg_op = 'UPDATE' then
    -- Clients can't rewrite when they first went.
    new.first_visited_on := coalesce(old.first_visited_on, new.first_visited_on);
  end if;
  return new;
end $$;
revoke execute on function private.visits_first_visit() from public, anon, authenticated;
create trigger visits_first_visit before insert or update on visits
  for each row execute function private.visits_first_visit();

-- 3. pin_place with a client-made id for new places.
drop function public.pin_place(text, place_category, double precision, double precision, numeric, text, text, uuid, text, double precision, double precision, text);
create function public.pin_place(
  p_name text, p_category place_category, p_lat double precision, p_lng double precision,
  p_score numeric default null,           -- 0.0-10.0, one decimal; null = "Not yet" (want to go)
  p_thought text default null,
  p_address text default null,
  p_place_id uuid default null,           -- picked a known place
  p_poi_id text default null,             -- picked a directory POI
  p_device_lat double precision default null, -- only to compute `verified`; never stored
  p_device_lng double precision default null,
  p_kind text default null,
  p_new_id uuid default null              -- id for a brand-new place, made on the phone
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  pid uuid := p_place_id;
  pt geography := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  near boolean := p_device_lat is not null
    and st_dwithin(pt, st_setsrid(st_makepoint(p_device_lng, p_device_lat), 4326)::geography, 150);
  k text := case when p_kind ~ '^[a-z]{2,20}$' then p_kind end;
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_score is not null and (p_score < 0 or p_score > 10) then raise exception 'score must be 0-10'; end if;
  p_score := round(p_score, 1);

  -- A known place the phone already has an id for (including one made earlier with p_new_id).
  if pid is not null and not exists (select 1 from places where id = pid) then
    pid := null;
  end if;
  if pid is null and p_poi_id is not null then
    select id into pid from places where poi_id = p_poi_id;
    if pid is null then
      insert into places (id, name, category, kind, location, address, poi_id, created_by)
        select coalesce(p_new_id, gen_random_uuid()), d.name, d.category, d.kind, d.location, coalesce(d.address, p_address), d.id, me
        from pois d where d.id = p_poi_id
        returning id into pid;
    end if;
  end if;
  if pid is null then
    insert into places (id, name, category, kind, location, address, created_by)
      values (coalesce(p_new_id, gen_random_uuid()), trim(p_name), p_category, k, pt, p_address, me)
      returning id into pid;
  end if;

  insert into visits (user_id, place_id, status, score, name_given, visit_count, first_visited_on, verified)
    values (me, pid, case when p_score is null then 'want' else 'been' end::visit_status, p_score, trim(p_name),
            case when p_score is null then 0 else 1 end, case when p_score is null then null else current_date end, near)
  on conflict (user_id, place_id) do update set
    status = excluded.status,
    score = excluded.score,
    name_given = excluded.name_given,
    visit_count = greatest(visits.visit_count, excluded.visit_count),
    first_visited_on = coalesce(visits.first_visited_on, excluded.first_visited_on),
    verified = visits.verified or excluded.verified,
    updated_at = now();

  if nullif(trim(p_thought), '') is not null then
    insert into thoughts (user_id, place_id, body) values (me, pid, trim(p_thought));
  end if;
  return pid;
end $$;
revoke execute on function public.pin_place(text, place_category, double precision, double precision, numeric, text, text, uuid, text, double precision, double precision, text, uuid) from public, anon;
grant execute on function public.pin_place(text, place_category, double precision, double precision, numeric, text, text, uuid, text, double precision, double precision, text, uuid) to authenticated;

-- 4. Photos bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 8 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

create policy photos_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_update_own on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_read_visible on storage.objects for select to authenticated
  using (bucket_id = 'photos'
         and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
         and private.can_see(auth.uid(), ((storage.foldername(name))[1])::uuid));
