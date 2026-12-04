-- Send a place to a friend (proposal 6, Robert's go Oct 20, 2026). The first design's "dares",
-- called what they do: a place lands on your friend's list with your note, shows on their Home,
-- and when they go and score it, you see their score. Built on `dares` and its rules
-- (20261019000033_privacy_fixes: only between connected people; a Just me visit completes
-- nothing; a block clears them). Three functions:
--
--  * send_place(to, place, note): one open send per friend and place (sending again updates the
--    note).
--  * respond_send(id, yes): the recipient says "Add to your list" (accepted) or "Not for me"
--    (declined). Adding it to the list itself is the app's ordinary want-to-go write.
--  * my_sends(): your sends both ways, with the place and the other person, dated by the week. The
--    sender sees the friend's score only when they can see that friend's map anyway.

create function public.send_place(p_to uuid, p_place uuid, p_message text default null)
returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  me uuid := auth.uid();
  v_id uuid;
  v_note text := left(nullif(trim(coalesce(p_message, '')), ''), 140);
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_to is null or p_to = me then raise exception 'send it to a friend'; end if;
  if not (private.can_see(me, p_to) or private.can_see(p_to, me)) then raise exception 'not connected'; end if;
  if not exists (select 1 from places where id = p_place and merged_into is null) then raise exception 'no such place'; end if;
  select d.id into v_id from dares d
  where d.from_user = me and d.to_user = p_to and d.place_id = p_place and d.status in ('open', 'accepted');
  if v_id is not null then
    update dares set message = v_note where id = v_id;
    return v_id;
  end if;
  insert into dares (from_user, to_user, place_id, message) values (me, p_to, p_place, v_note) returning id into v_id;
  return v_id;
end $$;

create function public.respond_send(p_id uuid, p_yes boolean)
returns void
language sql security definer set search_path = public as $$
  update dares set status = case when p_yes then 'accepted'::dare_status else 'declined'::dare_status end
  where id = p_id and to_user = auth.uid() and status = 'open';
$$;

create function public.my_sends()
returns table (id uuid, from_me boolean, other_id uuid, other_name text, other_handle text, other_color int,
               place_id uuid, place_name text, category place_category, kind text, address text,
               lat double precision, lng double precision, message text, status dare_status, score numeric, week date)
language sql stable security definer set search_path = public, extensions, private as $$
  select d.id, d.from_user = auth.uid(), o.id, o.display_name, o.handle, o.color::int,
         p.id, p.name, p.category, p.kind, p.address, st_y(p.location::geometry), st_x(p.location::geometry),
         d.message, d.status,
         case when d.from_user = auth.uid() and private.can_see(auth.uid(), d.to_user) then d.completion_score end,
         date_trunc('week', d.created_at)::date
  from dares d
  join places p on p.id = d.place_id
  join profiles o on o.id = case when d.from_user = auth.uid() then d.to_user else d.from_user end
  where (d.from_user = auth.uid() or d.to_user = auth.uid())
    and d.to_user is not null
    and d.status <> 'expired'
    and not private.blocked_between(d.from_user, d.to_user)
  order by d.created_at desc
  limit 60;
$$;

revoke execute on function public.send_place(uuid, uuid, text), public.respond_send(uuid, boolean), public.my_sends() from public, anon;
grant execute on function public.send_place(uuid, uuid, text), public.respond_send(uuid, boolean), public.my_sends() to authenticated;
