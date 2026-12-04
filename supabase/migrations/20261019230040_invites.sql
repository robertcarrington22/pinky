-- Invite links (Robert, Oct 19, 2026): "Invite a friend" sends a link that lands them on your map.
-- Each share makes a fresh one-time code. Opening it after sign-in shows who invited you; saying
-- yes makes you friends both ways, already accepted (the invite was the inviter's yes, the tap is
-- yours), so nobody waits on an approval. Codes expire after 30 days, never work across a block,
-- and live in the private schema: only these functions read them.

create table private.invites (
  code text primary key,
  inviter_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  used_by uuid references public.profiles on delete set null,
  used_at timestamptz
);
create index invites_inviter_idx on private.invites (inviter_id, created_at);
alter table private.invites enable row level security; -- no policies: functions only

-- A fresh code for one share. 12 URL-safe characters (72 random bits).
create function public.create_invite() returns text
language plpgsql security definer set search_path = public, private, extensions as $$
declare
  me uuid := auth.uid();
  c text;
begin
  if me is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from profiles where id = me) then raise exception 'no profile yet'; end if;
  if (select count(*) from private.invites where inviter_id = me and created_at > now() - interval '1 day') >= 50 then
    raise exception 'too many invites today';
  end if;
  loop
    c := translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/', '-_');
    exit when not exists (select 1 from private.invites where code = c);
  end loop;
  insert into private.invites (code, inviter_id) values (c, me);
  return c;
end $$;

-- The invite, if it still works for you: who sent it. Nothing changes until you accept.
create function private.usable_invite(p_code text, me uuid) returns private.invites
language sql stable security definer set search_path = public, private as $$
  select i.* from private.invites i
  where i.code = p_code
    and i.created_at > now() - interval '30 days'
    and i.inviter_id <> me
    and (i.used_by is null or i.used_by = me)
    and not private.blocked_between(me, i.inviter_id);
$$;
revoke execute on function private.usable_invite(text, uuid) from public, anon, authenticated;

create function public.invite_preview(p_code text)
returns table (id uuid, handle text, display_name text, avatar_url text, color int)
language plpgsql stable security definer set search_path = public, private as $$
declare
  inv private.invites;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into inv from private.usable_invite(p_code, auth.uid());
  if inv.code is null then return; end if;
  return query select p.id, p.handle, p.display_name, p.avatar_url, p.color::int from profiles p where p.id = inv.inviter_id;
end $$;

-- Say yes: friends both ways, accepted, and the code is spent. Empty if it doesn't work (expired,
-- used by someone else, your own, or across a block). Saying yes again is harmless.
create function public.accept_invite(p_code text)
returns table (id uuid, handle text, display_name text)
language plpgsql security definer set search_path = public, private as $$
declare
  me uuid := auth.uid();
  inv private.invites;
begin
  if me is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from profiles where profiles.id = me) then raise exception 'no profile yet'; end if;
  perform 1 from private.invites where code = p_code for update;
  select * into inv from private.usable_invite(p_code, me);
  if inv.code is null then return; end if;
  insert into follows (follower_id, followee_id, status)
  values (me, inv.inviter_id, 'accepted'), (inv.inviter_id, me, 'accepted')
  on conflict (follower_id, followee_id) do update set status = 'accepted';
  update private.invites set used_by = me, used_at = coalesce(used_at, now()) where code = p_code;
  return query select p.id, p.handle, p.display_name from profiles p where p.id = inv.inviter_id;
end $$;

revoke execute on function public.create_invite(), public.invite_preview(text), public.accept_invite(text) from public, anon;
grant execute on function public.create_invite(), public.invite_preview(text), public.accept_invite(text) to authenticated;
