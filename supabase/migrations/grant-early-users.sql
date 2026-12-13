-- ============================================================
-- Grant Full Access (profiles.unlocked = true) to everyone who registered
-- before version 1.1 was released.
--
-- Excluded, always:
--   - practicetracker.help+demo@gmail.com   (App Review demo account — must
--     stay unlocked = false so the reviewer sees the paywall)
--   - practicetracker.help+test*@gmail.com  (our own test accounts)
--
-- "Registered" = auth.users.created_at (the moment the account was created).
-- An account that registered before the cutoff but never created its profile
-- row (e.g. never confirmed its email) has nothing to update and is skipped.
--
-- HOW TO USE — Supabase Dashboard -> SQL Editor, run the three steps one by one:
--
--   1. Replace every __CUTOFF__ in this file with the 1.1 release moment in
--      UTC, e.g. 2026-12-15 09:00:00+00  (Edit -> Replace All). Until you do,
--      every query fails with "invalid input syntax for type timestamp with
--      time zone" — nothing can run with a missing date by accident.
--   2. Run STEP 1 (preview). Read the list, note the count.
--   3. Replace __EXPECTED_COUNT__ in STEP 2 with that count, then run STEP 2.
--      If the real number of updated rows differs (someone signed up or was
--      changed in between), it raises an error and the whole update is rolled
--      back — run STEP 1 again and repeat.
--   4. Run STEP 3 (verification).
--
-- Safe to re-run: STEP 2 only touches rows that are still unlocked = false.
-- ============================================================


-- ============================================================
-- STEP 1 — Preview (read-only). Who will get Full Access?
-- ============================================================

-- 1a) Summary
select
  count(*) filter (where not p.unlocked)                           as will_be_unlocked,
  count(*) filter (where p.unlocked)                               as already_unlocked,
  count(*)                                                         as eligible_total,
  '2026-12-13 16:57:00+00'::timestamptz                                        as cutoff
from public.profiles p
join auth.users u on u.id = p.id
where u.created_at < '2026-12-13 16:57:00+00'::timestamptz
  and lower(u.email) <> 'practicetracker.help+demo@gmail.com'
  and lower(p.email) <> 'practicetracker.help+demo@gmail.com'
  and lower(u.email) not like 'practicetracker.help+test%@gmail.com'
  and lower(p.email) not like 'practicetracker.help+test%@gmail.com';

-- 1b) The exact list that STEP 2 will update
select u.email, p.name, u.created_at as registered_at
from public.profiles p
join auth.users u on u.id = p.id
where u.created_at < '2026-12-13 16:57:00+00'::timestamptz
  and not p.unlocked
  and lower(u.email) <> 'practicetracker.help+demo@gmail.com'
  and lower(p.email) <> 'practicetracker.help+demo@gmail.com'
  and lower(u.email) not like 'practicetracker.help+test%@gmail.com'
  and lower(p.email) not like 'practicetracker.help+test%@gmail.com'
order by u.created_at;

-- 1c) Excluded accounts (for your eyes only — these are NOT touched)
select u.email, p.unlocked, u.created_at as registered_at
from public.profiles p
join auth.users u on u.id = p.id
where lower(u.email) = 'practicetracker.help+demo@gmail.com'
   or lower(p.email) = 'practicetracker.help+demo@gmail.com'
   or lower(u.email) like 'practicetracker.help+test%@gmail.com'
   or lower(p.email) like 'practicetracker.help+test%@gmail.com'
order by u.email;


-- ============================================================
-- STEP 2 — Apply (writes). Replace __EXPECTED_COUNT__ with the
-- will_be_unlocked number from STEP 1a first.
-- ============================================================

begin;

do $$
declare
  expected integer := 69;
  updated  integer;
begin
  update public.profiles p
     set unlocked = true
    from auth.users u
   where u.id = p.id
     and u.created_at < '2026-12-13 16:57:00+00'::timestamptz
     and not p.unlocked
     and lower(u.email) <> 'practicetracker.help+demo@gmail.com'
     and lower(p.email) <> 'practicetracker.help+demo@gmail.com'
     and lower(u.email) not like 'practicetracker.help+test%@gmail.com'
     and lower(p.email) not like 'practicetracker.help+test%@gmail.com';

  get diagnostics updated = row_count;

  if updated <> expected then
    raise exception 'Expected % rows, would update % — rolled back, nothing changed. Re-run STEP 1.',
      expected, updated;
  end if;

  raise notice 'Full Access granted to % accounts.', updated;
end $$;

commit;


-- ============================================================
-- STEP 3 — Verify (read-only)
-- ============================================================

-- 3a) Expected: still_locked = 0
select
  count(*) filter (where p.unlocked)     as unlocked,
  count(*) filter (where not p.unlocked) as still_locked
from public.profiles p
join auth.users u on u.id = p.id
where u.created_at < '2026-12-13 16:57:00+00'::timestamptz
  and lower(u.email) <> 'practicetracker.help+demo@gmail.com'
  and lower(p.email) <> 'practicetracker.help+demo@gmail.com'
  and lower(u.email) not like 'practicetracker.help+test%@gmail.com'
  and lower(p.email) not like 'practicetracker.help+test%@gmail.com';

-- 3b) Expected: the demo account shows unlocked = false.
--     If it shows true, it was unlocked earlier (not by this script) — reset it
--     with supabase/seed/demo-account.sql or tell the developer.
select u.email, p.unlocked
from public.profiles p
join auth.users u on u.id = p.id
where lower(u.email) = 'practicetracker.help+demo@gmail.com';

-- 3c) Accounts registered at or after the cutoff are untouched: every
--     unlocked = true here must have a row in public.purchases (a real purchase).
select u.email, u.created_at as registered_at, p.unlocked,
       exists (select 1 from public.purchases pu where pu.user_id = p.id) as has_purchase
from public.profiles p
join auth.users u on u.id = p.id
where u.created_at >= '2026-12-13 16:57:00+00'::timestamptz
  and p.unlocked
order by u.created_at;
