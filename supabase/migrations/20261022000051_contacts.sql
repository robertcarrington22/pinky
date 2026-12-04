-- Find friends from your contacts (Robert, Oct 22, 2026). Your phone hashes the emails and phone
-- numbers in your contacts and asks which belong to people on Pinky; the contacts themselves
-- never leave the phone and nothing you send is kept. What can be found: your sign-up email
-- (not Apple's private relay address) and, if you add it, your phone number, each kept only as
-- a salted SHA-256 hash. Anyone can turn it off (Friends > Edit: "Let friends find me from their
-- contacts"). A match is only a suggestion: following still needs the other person's yes, and
-- people who blocked each other never see each other. Lookups are limited per day.

alter table public.profiles add column if not exists findable boolean not null default true;

create table private.contact_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('email', 'phone')),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  -- The phone's last two digits, to show "Phone ending in 42"; nothing for email.
  hint text check (hint ~ '^[0-9]{2}$'),
  primary key (user_id, kind)
);
create index contact_keys_hash_idx on private.contact_keys (key_hash);

create table private.contact_lookups (
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create index contact_lookups_user_idx on private.contact_lookups (user_id, at);

-- The app hashes the same way (lib/contacts.ts): sha256("pinky:" + normalized), hex.
create or replace function private.contact_hash(p text) returns text
language sql immutable set search_path = extensions as $$
  select encode(extensions.digest('pinky:' || p, 'sha256'), 'hex')
$$;

-- Your sign-up email, as a hash. Apple's relay addresses can't be in anyone's contacts.
create or replace function private.sync_email_key() returns trigger
language plpgsql security definer set search_path = private, public, extensions as $$
begin
  if new.email is null or new.email ilike '%@privaterelay.appleid.com' then
    delete from private.contact_keys where user_id = new.id and kind = 'email';
  else
    insert into private.contact_keys (user_id, kind, key_hash)
    values (new.id, 'email', private.contact_hash(lower(trim(new.email))))
    on conflict (user_id, kind) do update set key_hash = excluded.key_hash;
  end if;
  return new;
end $$;

create trigger users_email_key after insert or update of email on auth.users
  for each row execute function private.sync_email_key();

insert into private.contact_keys (user_id, kind, key_hash)
select id, 'email', private.contact_hash(lower(trim(email)))
from auth.users
where email is not null and email not ilike '%@privaterelay.appleid.com'
on conflict (user_id, kind) do nothing;

-- Add, change or remove your phone (E.164, "+12125550123"; null removes it).
create or replace function public.set_my_phone(p_phone text) returns void
language plpgsql security definer set search_path = private, public, extensions as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_phone is null or p_phone = '' then
    delete from private.contact_keys where user_id = auth.uid() and kind = 'phone';
    return;
  end if;
  if p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'That doesn''t look like a phone number.'; end if;
  insert into private.contact_keys (user_id, kind, key_hash, hint)
  values (auth.uid(), 'phone', private.contact_hash(p_phone), right(p_phone, 2))
  on conflict (user_id, kind) do update set key_hash = excluded.key_hash, hint = excluded.hint;
end $$;

-- Whether you can be found, and the end of your phone number if you added one.
create or replace function public.my_contact_settings() returns table (findable boolean, phone_hint text, has_email boolean)
language sql stable security definer set search_path = private, public as $$
  select p.findable,
         (select k.hint from private.contact_keys k where k.user_id = p.id and k.kind = 'phone'),
         exists (select 1 from private.contact_keys k where k.user_id = p.id and k.kind = 'email')
  from public.profiles p where p.id = auth.uid()
$$;

create or replace function public.set_findable(p_on boolean) returns void
language sql security definer set search_path = public as $$
  update public.profiles set findable = coalesce(p_on, true) where id = auth.uid()
$$;

-- Which of these hashes are people on Pinky who can be found. At most 3,000 hashes a call and
-- 20 calls a day; nothing sent is stored.
create or replace function public.find_contacts(p_hashes text[])
returns table (id uuid, handle text, display_name text, color smallint, avatar_url text)
language plpgsql security definer set search_path = private, public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if coalesce(array_length(p_hashes, 1), 0) = 0 then return; end if;
  if array_length(p_hashes, 1) > 3000 then raise exception 'too many contacts at once'; end if;
  if (select count(*) from private.contact_lookups l where l.user_id = me and l.at > now() - interval '1 day') >= 20 then
    raise exception 'too many lookups today';
  end if;
  delete from private.contact_lookups l where l.user_id = me and l.at < now() - interval '2 days';
  insert into private.contact_lookups (user_id) values (me);
  return query
    select distinct p.id, p.handle, p.display_name, p.color, p.avatar_url
    from private.contact_keys k
    join public.profiles p on p.id = k.user_id
    where k.key_hash = any (p_hashes)
      and p.findable
      and p.id <> me
      and not private.blocked_between(me, p.id)
    limit 200;
end $$;

revoke all on function public.set_my_phone(text), public.my_contact_settings(), public.set_findable(boolean), public.find_contacts(text[]) from public, anon;
grant execute on function public.set_my_phone(text), public.my_contact_settings(), public.set_findable(boolean), public.find_contacts(text[]) to authenticated;
