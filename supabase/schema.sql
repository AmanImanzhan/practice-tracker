-- Practice Tracker — Supabase schema (tables + Row Level Security)
-- Run this once in Supabase Dashboard -> SQL Editor.

-- ============================================================
-- profiles
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text not null,
  practice_goal numeric,
  instrument text,
  theme text not null default 'classical',
  unlocked boolean not null default false,
  push_notifications_enabled boolean not null default true,
  daily_reminder_enabled boolean not null default false,
  daily_reminder_time text not null default '09:00',
  session_timer_alerts_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ============================================================
-- sessions
-- ============================================================
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  day_number integer not null,
  notes text,
  created_at timestamptz not null default now()
);

alter table public.sessions enable row level security;

create policy "sessions_select_own"
  on public.sessions for select
  using (auth.uid() = user_id);

create policy "sessions_insert_own"
  on public.sessions for insert
  with check (auth.uid() = user_id);

create policy "sessions_update_own"
  on public.sessions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "sessions_delete_own"
  on public.sessions for delete
  using (auth.uid() = user_id);

-- ============================================================
-- session_timings (child of sessions)
-- ============================================================
create table public.session_timings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  duration_minutes integer not null,
  label text
);

alter table public.session_timings enable row level security;

create policy "session_timings_select_own"
  on public.session_timings for select
  using (exists (
    select 1 from public.sessions s
    where s.id = session_timings.session_id and s.user_id = auth.uid()
  ));

create policy "session_timings_insert_own"
  on public.session_timings for insert
  with check (exists (
    select 1 from public.sessions s
    where s.id = session_timings.session_id and s.user_id = auth.uid()
  ));

create policy "session_timings_update_own"
  on public.session_timings for update
  using (exists (
    select 1 from public.sessions s
    where s.id = session_timings.session_id and s.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.sessions s
    where s.id = session_timings.session_id and s.user_id = auth.uid()
  ));

create policy "session_timings_delete_own"
  on public.session_timings for delete
  using (exists (
    select 1 from public.sessions s
    where s.id = session_timings.session_id and s.user_id = auth.uid()
  ));

-- ============================================================
-- repertoire (child of sessions)
-- ============================================================
create table public.repertoire (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  title text not null
);

alter table public.repertoire enable row level security;

create policy "repertoire_select_own"
  on public.repertoire for select
  using (exists (
    select 1 from public.sessions s
    where s.id = repertoire.session_id and s.user_id = auth.uid()
  ));

create policy "repertoire_insert_own"
  on public.repertoire for insert
  with check (exists (
    select 1 from public.sessions s
    where s.id = repertoire.session_id and s.user_id = auth.uid()
  ));

create policy "repertoire_update_own"
  on public.repertoire for update
  using (exists (
    select 1 from public.sessions s
    where s.id = repertoire.session_id and s.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.sessions s
    where s.id = repertoire.session_id and s.user_id = auth.uid()
  ));

create policy "repertoire_delete_own"
  on public.repertoire for delete
  using (exists (
    select 1 from public.sessions s
    where s.id = repertoire.session_id and s.user_id = auth.uid()
  ));

-- ============================================================
-- In-App Purchase (run only this block — everything above was already
-- applied earlier — once, in the Supabase Dashboard SQL Editor)
-- ============================================================

-- profiles.unlocked must only ever be flipped by the verify-purchase Edge
-- Function (via the service_role key), never directly by the signed-in user —
-- otherwise anyone could call `supabase.from('profiles').update({unlocked:true})`
-- from the client and skip the purchase entirely. RLS is row-level only, so the
-- guard is privileges + a trigger.
--
-- A column-level `revoke update (unlocked)` alone does NOT work: Supabase grants
-- table-level privileges to anon/authenticated, and a column revoke never
-- overrides a table grant. So the table-level write privileges are removed and
-- re-granted per column, without `unlocked`. Existing databases: apply
-- supabase/migrations/fix-profiles-grants.sql (same statements).
revoke all on public.profiles from anon;
revoke insert, update, delete, truncate, references, trigger on public.profiles from authenticated;
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on public.profiles from authenticated';
  end if;
end $$;
grant select on public.profiles to authenticated;

-- Matches the client's writes in repositories/supabase/SupabaseUserRepository.ts.
-- `id` is in UPDATE because PostgREST's upsert re-assigns it in ON CONFLICT DO
-- UPDATE; profiles_update_own (with check auth.uid() = id) still pins the row.
grant insert (id, email, name, practice_goal, instrument, theme)
  on public.profiles to authenticated;
grant update (
  id, email, name, practice_goal, instrument, theme,
  push_notifications_enabled, daily_reminder_enabled,
  daily_reminder_time, session_timer_alerts_enabled
) on public.profiles to authenticated;

-- Second line of defence: client roles (PostgREST SET ROLE anon/authenticated)
-- can never set or change `unlocked`, even if a future grant re-opens it.
-- service_role and postgres are unaffected. SECURITY INVOKER on purpose.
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

-- ============================================================
-- purchases — one verified row per Apple transaction, used both as an audit
-- trail and to stop the same transaction_id from unlocking a second account.
-- ============================================================
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id text not null,
  transaction_id text not null unique,
  environment text not null,
  purchased_at timestamptz not null default now()
);

alter table public.purchases enable row level security;

create policy "purchases_select_own"
  on public.purchases for select
  using (auth.uid() = user_id);

-- No insert/update/delete policy for anon/authenticated on purpose: only the
-- verify-purchase Edge Function (service_role, which bypasses RLS) may write here.
