-- ============================================================
-- Rollback of fix-profiles-grants.sql — returns public.profiles to the
-- pre-fix state (table-level privileges for anon and authenticated, no
-- trigger). NOTE: this re-opens the hole where clients can set `unlocked`.
--
-- The privilege list below matches what was observed before the fix
-- (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER — plus
-- MAINTAIN on Postgres 17+, Supabase's default). If the snapshot you took
-- before applying the fix differs, adjust this list to match it.
-- ============================================================

begin;

-- 1) Remove the trigger and its function.
drop trigger if exists profiles_protect_unlocked on public.profiles;
drop function if exists public.prevent_client_unlocked_change();

-- 2) Remove the column-level grants added by the fix.
revoke insert (id, email, name, practice_goal, instrument, theme)
  on public.profiles from authenticated;
revoke update (
  id, email, name, practice_goal, instrument, theme,
  push_notifications_enabled, daily_reminder_enabled,
  daily_reminder_time, session_timer_alerts_enabled
) on public.profiles from authenticated;

-- 3) Restore the table-level privileges.
grant select, insert, update, delete, truncate, references, trigger
  on public.profiles to anon, authenticated;
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'grant maintain on public.profiles to anon, authenticated';
  end if;
end $$;

commit;
