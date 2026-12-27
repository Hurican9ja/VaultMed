-- VaultMed Phase 7 — Admin Push Notifications for Access Requests ($0 Web Push / VAPID)
-- Run in Supabase SQL Editor AFTER 0005_access_requests.sql.
-- Safe & idempotent: can be re-run without breaking existing data.

create table if not exists public.admin_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  device_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_push_subscriptions_email_lowercase check (email = lower(email))
);

alter table public.admin_push_subscriptions enable row level security;
revoke all on table public.admin_push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_push_subscriptions to authenticated;

drop policy if exists admin_push_select on public.admin_push_subscriptions;
create policy admin_push_select
  on public.admin_push_subscriptions
  for select
  to authenticated
  using (
    (select private.is_admin_user())
    and (select auth.uid()) = user_id
  );

drop policy if exists admin_push_insert on public.admin_push_subscriptions;
create policy admin_push_insert
  on public.admin_push_subscriptions
  for insert
  to authenticated
  with check (
    (select private.is_admin_user())
    and (select auth.uid()) = user_id
    and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

drop policy if exists admin_push_update on public.admin_push_subscriptions;
create policy admin_push_update
  on public.admin_push_subscriptions
  for update
  to authenticated
  using (
    (select private.is_admin_user())
    and (select auth.uid()) = user_id
  )
  with check (
    (select private.is_admin_user())
    and (select auth.uid()) = user_id
    and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

drop policy if exists admin_push_delete on public.admin_push_subscriptions;
create policy admin_push_delete
  on public.admin_push_subscriptions
  for delete
  to authenticated
  using (
    (select private.is_admin_user())
    and (select auth.uid()) = user_id
  );

drop trigger if exists trg_admin_push_subscriptions_updated_at on public.admin_push_subscriptions;
create trigger trg_admin_push_subscriptions_updated_at
  before update on public.admin_push_subscriptions
  for each row execute function private.set_updated_at();

create index if not exists idx_admin_push_subscriptions_user_id
  on public.admin_push_subscriptions (user_id);
