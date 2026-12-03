-- Temporary export for scripts/enrich (python scripts/enrich/run.py export). Not a migration: run
-- each step by hand (Supabase MCP or SQL editor), and always run step 4. The Overture loader in
-- reverse: a one-time secret whose sha256 sits in a private table guards an RPC callable with the
-- publishable key, so no service key is ever needed. The directory is public facts; the secret
-- only keeps bulk paging off the open API.
--
-- 1. Setup. Replace :hash with the output of `python scripts/enrich/run.py export --secret`.
create table private.enrich_secret (hash text not null);
insert into private.enrich_secret values (':hash');

-- 2. The export RPC: places worth enriching (tier >= 2, open), paged by id, as one jsonb array
--    per call (a scalar result, so PostgREST's max-rows cap doesn't apply).
create function public.export_pois_for_enrich(secret text, after_id text, lim int) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, private as $$
begin
  if not exists (select 1 from private.enrich_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_array(p.id, p.name, p.search_name, p.category, p.kind, p.detail,
                                       st_y(p.location::geometry), st_x(p.location::geometry),
                                       p.address, p.website, p.instagram, p.tel, p.tier, p.closed) order by p.id)
    from (select * from public.pois
          where tier >= 2 and not closed and id > coalesce(after_id, '')
          order by id limit least(greatest(lim, 1), 5000)) p
  ), '[]'::jsonb);
end $$;
revoke execute on function public.export_pois_for_enrich(text, text, int) from public, authenticated;
grant execute on function public.export_pois_for_enrich(text, text, int) to anon;

-- 3. Download: python scripts/enrich/run.py export

-- 4. Teardown (always), then confirm both are gone (expect two nulls).
drop function public.export_pois_for_enrich(text, text, int);
drop table private.enrich_secret;
select to_regprocedure('public.export_pois_for_enrich(text,text,int)') fn, to_regclass('private.enrich_secret') tbl;
