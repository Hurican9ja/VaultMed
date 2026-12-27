-- VaultMed Phase 5 — Family Access Requests (100% Free Self-Service Onboarding)
-- Run this in Supabase SQL Editor AFTER 0004_admin_and_trash.sql.
-- Safe & idempotent: can be re-run without breaking existing data.

-- 1. Helper: checks that caller is a signed-in, non-anonymous user with a verified email
create or replace function private.is_verified_authenticated_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    );
$$;

revoke all on function private.is_verified_authenticated_user() from public, anon;
grant execute on function private.is_verified_authenticated_user() to authenticated;

-- 2. Access requests table (1 row per email — prevents spam)
create table if not exists public.access_requests (
  email text primary key,
  user_id uuid references auth.users(id) on delete set null,
  requester_name text,
  note text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_notified_at timestamptz,
  constraint access_requests_email_lowercase check (email = lower(email))
);

alter table public.access_requests enable row level security;
revoke all on table public.access_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.access_requests to authenticated;

drop policy if exists access_requests_select on public.access_requests;
create policy access_requests_select
  on public.access_requests
  for select
  to authenticated
  using (
    (select private.is_admin_user())
    or (
      (select private.is_verified_authenticated_user())
      and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    )
  );

drop policy if exists access_requests_insert_self on public.access_requests;
create policy access_requests_insert_self
  on public.access_requests
  for insert
  to authenticated
  with check (
    (select private.is_verified_authenticated_user())
    and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    and status = 'pending'
  );

-- Allow a requester to edit their name/note ONLY while still pending
-- (blocks declined requesters from resetting themselves to pending)
drop policy if exists access_requests_update_self_pending on public.access_requests;
create policy access_requests_update_self_pending
  on public.access_requests
  for update
  to authenticated
  using (
    (select private.is_verified_authenticated_user())
    and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    and status = 'pending'
  )
  with check (
    lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    and status = 'pending'
  );

drop policy if exists access_requests_update_admin on public.access_requests;
create policy access_requests_update_admin
  on public.access_requests
  for update
  to authenticated
  using ((select private.is_admin_user()))
  with check ((select private.is_admin_user()));

drop policy if exists access_requests_delete_admin on public.access_requests;
create policy access_requests_delete_admin
  on public.access_requests
  for delete
  to authenticated
  using ((select private.is_admin_user()));

drop trigger if exists trg_access_requests_updated_at on public.access_requests;
create trigger trg_access_requests_updated_at
  before update on public.access_requests
  for each row execute function private.set_updated_at();

create index if not exists idx_access_requests_pending
  on public.access_requests (created_at desc)
  where status = 'pending';
