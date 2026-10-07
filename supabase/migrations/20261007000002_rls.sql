-- Row level security on every table. No service key in the app, ever.

-- Can `viewer` see `owner`'s map? Yourself, or someone whose follow request you've had accepted.
create function can_see(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select viewer = owner
      or exists (select 1 from follows f
                 where f.follower_id = viewer and f.followee_id = owner and f.status = 'accepted');
$$;

alter table profiles enable row level security;
alter table neighborhoods enable row level security;
alter table pois enable row level security;
alter table places enable row level security;
alter table visits enable row level security;
alter table thoughts enable row level security;
alter table score_history enable row level security;
alter table follows enable row level security;
alter table dares enable row level security;
alter table activity enable row level security;
alter table push_tokens enable row level security;

-- Profiles: anyone signed in can find people (handle, name, color); only you edit yours.
create policy profiles_read on profiles for select to authenticated using (true);
create policy profiles_insert on profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_update on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Reference data: read-only.
create policy neighborhoods_read on neighborhoods for select to authenticated using (true);
create policy pois_read on pois for select to authenticated using (true);

-- Places are shared canonical rows; created only through pin_place().
create policy places_read on places for select to authenticated using (true);

-- Visits: yours, plus people you can see (minus their "Only me" places). Writes go through RPCs.
create policy visits_read on visits for select to authenticated
  using (user_id = auth.uid() or (not only_me and can_see(auth.uid(), user_id)));
create policy visits_update_own on visits for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy visits_delete_own on visits for delete to authenticated using (user_id = auth.uid());

-- Thoughts: always yours; others only when you shared that line and they can see you.
create policy thoughts_read on thoughts for select to authenticated
  using (user_id = auth.uid() or (shared and can_see(auth.uid(), user_id)));
create policy thoughts_insert on thoughts for insert to authenticated with check (user_id = auth.uid());
create policy thoughts_update on thoughts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy thoughts_delete on thoughts for delete to authenticated using (user_id = auth.uid());

-- Score history: your own only.
create policy score_history_read on score_history for select to authenticated using (user_id = auth.uid());

-- Follows: you see edges you're part of; you create/delete your own; the followee accepts.
create policy follows_read on follows for select to authenticated
  using (follower_id = auth.uid() or followee_id = auth.uid());
create policy follows_insert on follows for insert to authenticated
  with check (follower_id = auth.uid() and status = 'pending');
create policy follows_accept on follows for update to authenticated
  using (followee_id = auth.uid()) with check (followee_id = auth.uid());
create policy follows_delete on follows for delete to authenticated
  using (follower_id = auth.uid() or followee_id = auth.uid());

-- Dares: only the two people involved. Responding goes through respond_dare().
create policy dares_read on dares for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
create policy dares_insert on dares for insert to authenticated
  with check (from_user = auth.uid() and status = 'open');

-- Activity: yours and people you can see.
create policy activity_read on activity for select to authenticated using (can_see(auth.uid(), actor_id));

-- Push tokens: yours.
create policy push_tokens_own on push_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Anti-gaming: columns the leaderboard trusts are never client-writable.
-- `visits.verified` is set only by pin_place(); `profiles.created_at` (account age) only by default.
revoke insert, update on profiles from authenticated, anon;
grant insert (id, handle, display_name, avatar_url, color, follow_approval, moved_in_on) on profiles to authenticated;
grant update (handle, display_name, avatar_url, color, follow_approval, moved_in_on) on profiles to authenticated;
revoke insert, update on visits from authenticated, anon;
grant update (status, score, visit_count, only_me, updated_at) on visits to authenticated;

-- Follow a profile that doesn't require approval → accepted immediately.
create function follows_auto_accept() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not (select follow_approval from profiles where id = new.followee_id) then
    new.status := 'accepted';
  end if;
  return new;
end $$;
create trigger follows_auto_accept before insert on follows for each row execute function follows_auto_accept();
