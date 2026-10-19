-- A sent place's score follows the same rules as the rest of your map (Oct 20). When a friend
-- you sent a place to scores it, their score lands in dares.completion_score. Two gaps:
--   1. The sender could select that column directly (033's column grant), even when they
--      can't see the recipient's map (a one-way follow).
--   2. my_sends showed it even when the recipient made the place Just me.
-- The app reads sends only through my_sends, so the column goes and my_sends checks Just me.

revoke select (completion_score) on public.dares from authenticated;

create or replace function public.my_sends()
returns table(id uuid, from_me boolean, other_id uuid, other_name text, other_handle text, other_color integer,
              place_id uuid, place_name text, category place_category, kind text, address text,
              lat double precision, lng double precision, message text, status dare_status, score numeric, week date)
language sql stable security definer
set search_path to 'public', 'extensions', 'private'
as $$
  select d.id, d.from_user = auth.uid(), o.id, o.display_name, o.handle, o.color::int,
         p.id, p.name, p.category, p.kind, p.address, st_y(p.location::geometry), st_x(p.location::geometry),
         d.message, d.status,
         case when d.from_user = auth.uid()
               and private.can_see(auth.uid(), d.to_user)
               and not private.place_hidden(d.to_user, d.place_id)
              then d.completion_score end,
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
