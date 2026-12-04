-- Quiet notifications (Robert, Oct 21, 2026: "build all", proposal 5). Two kinds, each with its
-- own switch (notify_prefs):
--   * Right away: "Priya sent you Russ & Daughters". A send is a message; it says nothing about
--     where anyone is.
--   * Sunday morning, one summary of your week: a place you loved went on a friend's list, a
--     friend went to a place you sent, how many friends went somewhere new. Friends' activity
--     is never pushed as it happens: that would tell you where and when someone was, finer
--     than the week (CLAUDE.md "Never"). Everything follows the map's rules: only friends whose
--     map you can see, never a Just me place, never across a block.
-- Delivery: a private queue, flushed every minute to Expo's push service with pg_net.

create extension if not exists pg_net with schema extensions;

create table public.notify_prefs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  sends boolean not null default true,
  weekly boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notify_prefs enable row level security;
create policy notify_prefs_own on public.notify_prefs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.notify_prefs from anon;
grant select, insert, update on public.notify_prefs to authenticated;

create table private.push_queue (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index push_queue_unsent_idx on private.push_queue (id) where sent_at is null;

-- On unless you turned it off.
create or replace function private.wants(p_user uuid, p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select case p_kind when 'sends' then n.sends when 'weekly' then n.weekly end from notify_prefs n where n.user_id = p_user), true)
$$;

-- "Priya sent you Russ & Daughters", with their note.
create or replace function private.notify_send() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.to_user is not null and new.status = 'open'
     and private.wants(new.to_user, 'sends')
     and not private.blocked_between(new.from_user, new.to_user) then
    insert into private.push_queue (user_id, title, body, data)
    select new.to_user,
           pr.display_name || ' sent you ' || p.name,
           coalesce(nullif(btrim(new.message), ''), 'It’s on your Home.'),
           jsonb_build_object('type', 'send', 'placeId', new.place_id)
    from profiles pr, places p
    where pr.id = new.from_user and p.id = new.place_id;
  end if;
  return new;
end;
$$;
create trigger dares_notify after insert on public.dares
  for each row execute function private.notify_send();

-- Sunday: one line about your week, for everyone who has a phone to send it to.
create or replace function private.weekly_digest() returns int
language plpgsql security definer set search_path = public, private as $$
declare
  u record;
  parts text[];
  added record;
  went record;
  new_friends int;
  n int := 0;
begin
  for u in
    select distinct t.user_id as id from push_tokens t where private.wants(t.user_id, 'weekly')
  loop
    parts := '{}';
    -- A place you loved went on a friend's list this week.
    select f.display_name as who, p.name as place, my.score
      into added
      from visits fv
      join visits my on my.place_id = fv.place_id and my.user_id = u.id
      join profiles f on f.id = fv.user_id
      join places p on p.id = fv.place_id
     where fv.user_id <> u.id and fv.status = 'want' and fv.listed_on >= current_date - 7
       and not coalesce(fv.only_me, false)
       and my.status = 'been' and my.score >= 8 and not coalesce(my.only_me, false)
       and private.can_see(u.id, fv.user_id) and not private.blocked_between(u.id, fv.user_id)
     order by my.score desc
     limit 1;
    if found then
      parts := parts || (added.place || ', your ' || trim(to_char(added.score, 'FM90.0')) || ', is on ' || added.who || '’s list now');
    end if;
    -- A friend went to a place you sent them.
    select f.display_name as who, p.name as place, d.completion_score as score
      into went
      from dares d
      join profiles f on f.id = d.to_user
      join places p on p.id = d.place_id
     where d.from_user = u.id and d.status = 'completed' and d.completed_at > now() - interval '8 days'
       and private.can_see(u.id, d.to_user) and not private.place_hidden(d.to_user, d.place_id)
       and not private.blocked_between(u.id, d.to_user)
     order by d.completed_at desc
     limit 1;
    if found then
      parts := parts || (went.who || ' went to ' || went.place || ', the place you sent' ||
                         case when went.score is not null then ': a ' || trim(to_char(went.score, 'FM90.0')) else '' end);
    end if;
    -- Friends who went somewhere new.
    select count(distinct v.user_id) into new_friends
      from visits v
     where v.user_id <> u.id and v.status = 'been' and v.first_visited_on >= current_date - 7
       and not coalesce(v.only_me, false)
       and private.can_see(u.id, v.user_id) and not private.blocked_between(u.id, v.user_id);
    if new_friends > 0 then
      parts := parts || (new_friends || case when new_friends = 1 then ' friend' else ' friends' end || ' went somewhere new');
    end if;
    if array_length(parts, 1) > 0 then
      insert into push_queue (user_id, title, body, data)
      values (u.id, 'Your week on Pinky', array_to_string(parts[1:2], ' · '), jsonb_build_object('type', 'weekly'));
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Hand what's waiting to Expo's push service, up to 100 at a time, then mark it sent.
create or replace function private.flush_push() returns int
language plpgsql security definer set search_path = public, private, extensions as $$
declare
  ids bigint[];
  msgs jsonb;
begin
  select array_agg(id) into ids from (
    select id from push_queue where sent_at is null order by id limit 100 for update skip locked
  ) q;
  if ids is null then
    return 0;
  end if;
  select jsonb_agg(jsonb_build_object('to', t.token, 'title', q.title, 'body', q.body, 'data', q.data, 'sound', 'default'))
    into msgs
    from push_queue q join push_tokens t on t.user_id = q.user_id
   where q.id = any(ids);
  if msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := msgs,
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb
    );
  end if;
  update push_queue set sent_at = now() where id = any(ids);
  return array_length(ids, 1);
end;
$$;

revoke execute on function private.wants(uuid, text), private.notify_send(), private.weekly_digest(), private.flush_push() from public, anon, authenticated;

select cron.schedule('pinky-push-flush', '* * * * *', 'select private.flush_push()');
-- 14:00 UTC is 10 am in New York in summer, 9 am in winter.
select cron.schedule('pinky-weekly-digest', '0 14 * * 0', 'select private.weekly_digest()');
