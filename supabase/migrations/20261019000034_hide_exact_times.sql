-- S-06 (docs/SECURITY.md): friends got your exact dates and times through the API (when you
-- first went, the second you last changed a place, when a note was written), though the app
-- only ever shows the week. The exact columns leave the API; the app reads through
-- sync_visits / sync_thoughts and writes notes through save_thought (previous migration),
-- which give other people the week and you your own exact dates.
--
-- APPLY ONLY AFTER the app build that uses sync_visits / sync_thoughts / save_thought is the
-- one people run: older builds read these columns directly, so their sync would stop.

revoke select on public.visits from anon, authenticated;
grant select (user_id, place_id, status, score, name_given, visit_count, verified, only_me) on public.visits to authenticated;

revoke select on public.thoughts from anon, authenticated;
grant select (id, user_id, place_id, body, shared, photo_path) on public.thoughts to authenticated;
-- Notes are written through save_thought: an upsert needs to read the columns it updates.
revoke insert on public.thoughts from anon, authenticated;
