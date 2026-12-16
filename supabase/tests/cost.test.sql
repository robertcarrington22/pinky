-- pgTAP: cost guards (migration 20261019000036_cost_guards; finding S-11 in docs/SECURITY.md).
-- Run with `supabase test db` (needs Docker). Before the fix, checks 1-4 and 9 failed: any
-- signed-in account started a 7-day unlimited trial from the API, and nothing capped AI
-- requests across everyone.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000008a1', 'ana@cost.test'),
  ('00000000-0000-0000-0000-0000000008b2', 'ben@cost.test');

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- The trial, closed (the default until billing).
select pg_temp.as_user('00000000-0000-0000-0000-0000000008a1');
select throws_ok($$ select plus_start_trial() $$, 'P0001', 'trial_closed', 'a throwaway account can''t start a free trial');
select is((select trial_available from plus_status()), false, 'and the app is told there''s none');
select throws_ok($$ select * from private.config $$, '42501', null, 'the switches aren''t readable from the API');
select throws_ok($$ update private.config set trial_open = true $$, '42501', null, 'nor changeable');

-- Open.
reset role;
update private.config set trial_open = true;
select pg_temp.as_user('00000000-0000-0000-0000-0000000008a1');
select is((select trial_available from plus_status()), true, 'open, the trial is offered');
select ok((select plus_start_trial()) > now() + interval '6 days', 'and starts for 7 days');
reset role;

-- The day's cap, across everyone.
delete from private.assistant_calls where at < now() - interval '1 day';
update private.config set assistant_daily_cap = (select count(*) from private.assistant_calls) + 2;
select ok(assistant_allow('00000000-0000-0000-0000-0000000008a1'), 'under the cap, a request goes');
select ok(assistant_allow('00000000-0000-0000-0000-0000000008b2'), 'another person''s too');
select ok(not assistant_allow('00000000-0000-0000-0000-0000000008c3'), 'at the cap, no one''s does, even a first request');

select pg_temp.as_user('00000000-0000-0000-0000-0000000008a1');
select throws_ok($$ select assistant_allow('x') $$, '42501', null, 'only the assistant function can take a request');
reset role;

select * from finish();
rollback;
