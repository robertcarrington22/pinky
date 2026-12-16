-- S-12 (docs/SECURITY.md): review_login_check counted failed tries across everyone and every
-- email, so anyone could lock the App Review account out for an hour with 10 wrong tries on
-- any address. Now an email that isn't the review account is a plain no (nothing counted),
-- and failures are counted per review email. Guessing the code stays out of reach
-- (10 tries an hour against a 6-digit code).
-- Residual: someone who knows the review email can still lock it for an hour, so keep that
-- address unguessable and out of anything public (it lives only in App Store Connect).

alter table private.review_attempts add column email text;

create or replace function public.review_login_check(p_email text, p_code text) returns boolean
language plpgsql security definer set search_path = public, private, extensions as $$
declare
  e text := lower(trim(p_email));
  ok boolean;
begin
  if not exists (select 1 from private.review_login r where r.email = e) then
    return false;
  end if;
  if (select count(*) from private.review_attempts a
      where a.email = e and not a.ok and a.at > now() - interval '1 hour') >= 10 then
    return false;
  end if;
  ok := exists (select 1 from private.review_login r
                where r.email = e
                  and r.code_sha256 = encode(extensions.digest(trim(p_code), 'sha256'), 'hex'));
  insert into private.review_attempts (email, ok) values (e, ok);
  delete from private.review_attempts where at < now() - interval '1 day';
  return ok;
end $$;
revoke execute on function public.review_login_check(text, text) from public, anon, authenticated;
grant execute on function public.review_login_check(text, text) to service_role;
