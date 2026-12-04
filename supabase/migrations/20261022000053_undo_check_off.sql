-- Undo a check-off (Robert, Oct 22, 2026: "I accidentally rated one of the places on my list and
-- it checked it off my list"). Scoring a place on your list checks it off; undo puts it back
-- exactly as it was: on your list, no score, and without the visit date and check-off date the
-- score set. The visit triggers keep those dates once set, so undo tells them it's an undo.
-- Only a place you checked off today can be undone, and only by you.

create or replace function private.visits_first_visit() returns trigger
language plpgsql set search_path to 'public', 'extensions' as $function$
begin
  if new.status = 'been' and new.first_visited_on is null then
    new.first_visited_on := current_date;
  end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('pinky.undo_check_off', true), '') <> 'on' then
    new.first_visited_on := coalesce(old.first_visited_on, new.first_visited_on);
  end if;
  return new;
end $function$;

create or replace function private.visits_list_dates() returns trigger
language plpgsql set search_path to 'public', 'extensions' as $function$
begin
  if new.status = 'want' and (tg_op = 'INSERT' or old.status is distinct from 'want') then
    new.listed_on := coalesce(new.listed_on, current_date);
  end if;
  if tg_op = 'UPDATE' and old.status = 'want' and new.status = 'been' then
    new.checked_off_on := current_date;
  end if;
  if tg_op = 'UPDATE' then
    new.listed_on := coalesce(old.listed_on, new.listed_on);
    if not (old.status = 'want' and new.status = 'been') and coalesce(current_setting('pinky.undo_check_off', true), '') <> 'on' then
      new.checked_off_on := old.checked_off_on;
    end if;
  end if;
  return new;
end $function$;

-- Back on your list. p_visit_count and p_first_visited_on are what the place had before the
-- score (normally 0 and null; a place auto check-in already pinned keeps its date).
create or replace function public.undo_check_off(p_place uuid, p_visit_count integer default 0, p_first_visited_on date default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare done boolean;
begin
  perform set_config('pinky.undo_check_off', 'on', true);
  update public.visits
     set status = 'want', score = null, visit_count = greatest(coalesce(p_visit_count, 0), 0),
         first_visited_on = case when p_first_visited_on <= current_date then p_first_visited_on end,
         checked_off_on = null, updated_at = now()
   where user_id = auth.uid() and place_id = p_place and status = 'been' and checked_off_on = current_date;
  done := found;
  perform set_config('pinky.undo_check_off', '', true);
  return done;
end $$;

revoke all on function public.undo_check_off(uuid, integer, date) from public, anon;
grant execute on function public.undo_check_off(uuid, integer, date) to authenticated;
