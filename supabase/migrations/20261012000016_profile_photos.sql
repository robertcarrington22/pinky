-- Profile pictures and two more colors (Robert, Oct 12, 2026).
--
--  1. profiles.color: the palette grows from 6 to 8 (black and white join), so the check
--     widens to 0..7. Existing values keep their meaning; the palette only appends.
--  2. A private `avatars` bucket. profiles.avatar_url holds the object path
--     ("<uid>/avatar-<time>.jpg"). You write under your own folder; anyone signed in can
--     read, like the rest of a profile (name, handle, color), through signed links.

alter table profiles drop constraint if exists profiles_color_check;
alter table profiles add constraint profiles_color_check check (color between 0 and 7);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_read_signed_in on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
