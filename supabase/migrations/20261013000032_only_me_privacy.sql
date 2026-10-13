-- "Just me" means just me (Robert, Oct 13, 2026: "add places without friends seeing it…
-- some sense of user privacy built in"). visits.only_me already hid the visit itself; this
-- makes everything attached to it follow: a note you shared on a just-me place, its photo,
-- and the AI's view of your notes are hidden from friends too. Flip the place back and the
-- notes you'd shared come back as they were.

-- Is this person's place hidden from others? Security definer: a friend can't see an only_me
-- visit through row rules, so the check has to look past them.
create function private.place_hidden(p_user uuid, p_place uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from visits v where v.user_id = p_user and v.place_id = p_place and v.only_me)
$$;
revoke execute on function private.place_hidden(uuid, uuid) from public, anon;
grant execute on function private.place_hidden(uuid, uuid) to authenticated, service_role;

-- Notes: yours always; others' only when shared, they can see you, and the place isn't just-me.
drop policy thoughts_read on thoughts;
create policy thoughts_read on thoughts for select to authenticated
  using (user_id = auth.uid()
         or (shared and private.can_see(auth.uid(), user_id) and not private.place_hidden(user_id, place_id)));

-- The AI reads friends' notes through this; same rule.
create or replace function private.shared_note(p_user uuid, p_place uuid) returns text
language sql stable security definer set search_path = public as $$
  select left(t.body, 140) from thoughts t
  where t.user_id = p_user and t.place_id = p_place and t.shared and t.body <> ''
    and not private.place_hidden(p_user, p_place)
  order by t.visited_on desc, t.created_at desc limit 1
$$;

-- Photos: yours always; someone else's only when it belongs to a note they could read.
-- (Before, any follower could read any file in your folder if they had its path.)
create function private.photo_visible(p_viewer uuid, p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from thoughts t
    where t.photo_path = p_path and t.shared
      and private.can_see(p_viewer, t.user_id)
      and not private.place_hidden(t.user_id, t.place_id))
$$;
revoke execute on function private.photo_visible(uuid, text) from public, anon;
grant execute on function private.photo_visible(uuid, text) to authenticated, service_role;

drop policy photos_read_visible on storage.objects;
create policy photos_read_visible on storage.objects for select to authenticated
  using (bucket_id = 'photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or private.photo_visible(auth.uid(), name)));
