-- ============================================================
-- Fix: profiles.unlocked was writable by clients.
--
-- `revoke update (unlocked) on public.profiles` had no effect: anon and
-- authenticated hold table-level privileges on profiles, and a column-level
-- revoke never overrides a table-level grant. This replaces the table-level
-- write privileges with column-level ones that exclude `unlocked`, and adds a
-- trigger as a second line of defence.
--
-- Client writes to profiles (repositories/supabase/SupabaseUserRepository.ts):
--   saveProfile    -> UPSERT (id, email, name, practice_goal, instrument, theme)
--                     PostgREST turns this into INSERT ... ON CONFLICT (id)
--                     DO UPDATE SET <every payload column, including id>,
--                     so UPDATE is needed on all six (id included).
--   updateSettings -> UPDATE (theme, instrument, practice_goal, name,
--                     push_notifications_enabled, daily_reminder_enabled,
--                     daily_reminder_time, session_timer_alerts_enabled)
-- The client never deletes profiles (account deletion goes through the
-- delete-account Edge Function -> auth.admin.deleteUser -> ON DELETE CASCADE).
-- Only verify-purchase (service_role) writes `unlocked`.
--
-- Run once in Supabase Dashboard -> SQL Editor. Rollback:
-- supabase/migrations/rollback-profiles-grants.sql
-- ============================================================

begin;

-- 1) anon: no access at all (the app never reads profiles before sign-in).
revoke all on public.profiles from anon;

-- 2) authenticated: drop table-level write privileges, keep SELECT.
revoke insert, update, delete, truncate, references, trigger on public.profiles from authenticated;
-- Postgres 17+ also has MAINTAIN; harmless if it was never granted.
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on public.profiles from authenticated';
  end if;
end $$;
grant select on public.profiles to authenticated;

-- 3) Column-level write privileges, without `unlocked` and `created_at`.
grant insert (id, email, name, practice_goal, instrument, theme)
  on public.profiles to authenticated;

-- `id` is here only because PostgREST's upsert re-assigns it in ON CONFLICT DO
-- UPDATE; the profiles_update_own policy (with check auth.uid() = id) still
-- makes it impossible to point a row at another user.
grant update (
  id, email, name, practice_goal, instrument, theme,
  push_notifications_enabled, daily_reminder_enabled,
  daily_reminder_time, session_timer_alerts_enabled
) on public.profiles to authenticated;

-- 4) Defence in depth: even if a future grant re-opens the column, client
--    roles cannot set or change `unlocked`. PostgREST runs requests as the
--    anon/authenticated role (SET ROLE), so current_user identifies the caller;
--    service_role (Edge Functions) and postgres (SQL Editor) are unaffected.
--    SECURITY INVOKER on purpose — a definer function would always see its owner.
create or replace function public.prevent_client_unlocked_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' and new.unlocked then
      raise exception 'profiles.unlocked can only be set by the server'
        using errcode = '42501';
    elsif tg_op = 'UPDATE' and new.unlocked is distinct from old.unlocked then
      raise exception 'profiles.unlocked can only be set by the server'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_unlocked on public.profiles;
create trigger profiles_protect_unlocked
  before insert or update on public.profiles
  for each row execute function public.prevent_client_unlocked_change();

commit;

-- ============================================================
-- After commit — verification (read-only):
--
-- select grantee, privilege_type from information_schema.role_table_grants
-- where table_schema = 'public' and table_name = 'profiles'
--   and grantee in ('anon', 'authenticated') order by 1, 2;
--   -> expected: only authenticated | SELECT
--
-- select grantee, column_name, privilege_type from information_schema.column_privileges
-- where table_schema = 'public' and table_name = 'profiles'
--   and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE')
-- order by 1, 3, 2;
--   -> expected: INSERT on 6 columns, UPDATE on 10 columns, never `unlocked`
-- ============================================================
