-- pgTAP: the App Review sign-in check (migration 20261019000037_review_login_per_email;
-- finding S-12 in docs/SECURITY.md). Run with `supabase test db` (needs Docker). Before the
-- fix, check 1 failed: ten wrong tries on any other address locked the review account out.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into private.review_login (email, code_sha256)
values ('review@s12.test', encode(extensions.digest('424242', 'sha256'), 'hex'));

-- A stranger hammers other addresses.
select count(*) from (select review_login_check('someone' || i || '@s12.test', '000000') from generate_series(1, 12) i) t;
select is(review_login_check('Review@s12.test ', '424242'), true, 'wrong tries on other addresses don''t lock the review account');
select is((select count(*)::int from private.review_attempts where email like 'someone%'), 0, 'and aren''t even recorded');

-- Someone guesses at the review account itself.
select is(review_login_check('review@s12.test', '000000'), false, 'a wrong code fails');
select count(*) from (select review_login_check('review@s12.test', '00000' || i) from generate_series(1, 9) i) t;
select is(review_login_check('review@s12.test', '424242'), false, 'ten wrong codes in an hour still lock that account');
select is((select count(*)::int from private.review_attempts where email = 'review@s12.test' and not ok), 10, 'counted against that email');

set local role authenticated;
select throws_ok($$ select review_login_check('review@s12.test', '424242') $$, '42501', null, 'only the review-login function can ask');
reset role;

select * from finish();
rollback;
