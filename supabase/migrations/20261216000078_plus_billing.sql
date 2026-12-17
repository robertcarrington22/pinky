-- Pinky+ billing: App Store subscriptions through RevenueCat (Dec 16, 2026).
--
-- The app buys and restores with StoreKit through RevenueCat (app/src/data/billing.ts). It never
-- tells the server it's subscribed. Instead two edge functions ask RevenueCat's REST API with
-- the secret key and write what it says here, with the service key:
--   * plus-webhook: RevenueCat calls it on every purchase, renewal, cancellation, expiry,
--     refund and transfer (supabase/functions/plus-webhook).
--   * plus-sync: the app calls it right after a purchase or restore, so you don't wait for the
--     webhook (supabase/functions/plus-sync).
-- Either way active_until is the Pinky+ entitlement's expiry as RevenueCat reports it; plus_take
-- and plus_status already read it.
--
-- The 7-day trial is now the App Store introductory offer, so the server-side trial goes (with it,
-- private.config.trial_open from 076 has nothing left to open; leave it off). It was
-- free unlimited AI for any throwaway account (docs/SECURITY.md S-11).

alter table private.plus add column store_synced_at timestamptz;

-- For the billing functions only: set this person's Pinky+ to what RevenueCat says.
-- p_until null means no active entitlement. p_lifetime true means no expiry (not sold today).
create function public.plus_set_from_store(p_user uuid, p_until timestamptz, p_lifetime boolean default false)
returns void
language sql security definer set search_path = public, private as $$
  insert into private.plus (user_id, active_until, store_synced_at)
  values (p_user, case when p_lifetime then 'infinity'::timestamptz else p_until end, now())
  on conflict (user_id) do update
    set active_until = excluded.active_until,
        store_synced_at = excluded.store_synced_at
$$;

revoke execute on function public.plus_set_from_store(uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.plus_set_from_store(uuid, timestamptz, boolean) to service_role;

drop function if exists public.plus_start_trial();
