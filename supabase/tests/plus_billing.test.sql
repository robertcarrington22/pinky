-- pgTAP: Pinky+ from the App Store (RevenueCat via the plus-billing edge function).
-- Run with `supabase test db` (needs Docker). The rules under test: only the service role
-- sets Pinky+; what it sets is what plus_status and plus_take read; the server trial is gone.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'buyer@plus.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'lapsed@plus.test');

-- The service role (the edge function) sets it.
select plus_set_from_store('00000000-0000-0000-0000-0000000000e1', now() + interval '1 year');
select is(plus_take('00000000-0000-0000-0000-0000000000e1'), 'plus', 'store: an active subscription is plus');
select is((select free_used from private.plus where user_id = '00000000-0000-0000-0000-0000000000e1'), 0, 'store: subscribers don''t spend free tries');
select isnt((select store_synced_at from private.plus where user_id = '00000000-0000-0000-0000-0000000000e1'), null, 'store: records when it last synced');

-- Expired or refunded: back to the free tries, which were never touched.
select plus_set_from_store('00000000-0000-0000-0000-0000000000e2', now() - interval '1 day');
select is(plus_take('00000000-0000-0000-0000-0000000000e2'), 'free', 'store: expired falls back to free tries');
select plus_set_from_store('00000000-0000-0000-0000-0000000000e2', null);
select is((select active_until from private.plus where user_id = '00000000-0000-0000-0000-0000000000e2'), null, 'store: no entitlement clears it');
select plus_set_from_store('00000000-0000-0000-0000-0000000000e2', null, true);
select is(plus_take('00000000-0000-0000-0000-0000000000e2'), 'plus', 'store: lifetime never expires');

-- The person sees it, and can't set it.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000e1", "role": "authenticated"}', true);
set local role authenticated;
select is((select active from plus_status()), true, 'status: the subscriber sees Pinky+ on');
select throws_ok($$ select plus_set_from_store('00000000-0000-0000-0000-0000000000e1', now() + interval '10 years') $$, '42501', null, 'users can''t set their own Pinky+');
reset role;

set local role anon;
select throws_ok($$ select plus_set_from_store('00000000-0000-0000-0000-0000000000e1', null) $$, '42501', null, 'anon can''t set Pinky+');
reset role;

select hasnt_function('public', 'plus_start_trial', 'the server-side trial is gone (the App Store intro offer replaces it)');

select * from finish();
rollback;
