-- Your list: when a place went on it, and when you checked it off (want -> been).
-- Set by the server, never by the client.

alter table visits add column listed_on date;
alter table visits add column checked_off_on date;

create function private.visits_list_dates() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if new.status = 'want' and (tg_op = 'INSERT' or old.status is distinct from 'want') then
    new.listed_on := coalesce(new.listed_on, current_date);
  end if;
  if tg_op = 'UPDATE' and old.status = 'want' and new.status = 'been' then
    new.checked_off_on := current_date;
  end if;
  if tg_op = 'UPDATE' then
    -- Clients can't rewrite list history.
    new.listed_on := coalesce(old.listed_on, new.listed_on);
    if not (old.status = 'want' and new.status = 'been') then
      new.checked_off_on := old.checked_off_on;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.visits_list_dates() from public, anon, authenticated;

create trigger visits_list_dates before insert or update on visits
  for each row execute function private.visits_list_dates();
