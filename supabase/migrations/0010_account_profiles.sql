-- VaultMed Phase 10 — Full Account Profiles (Avatars, Bio, Profile Page & Scoped Search)
-- Run in Supabase SQL Editor AFTER 0009_fix_spaces_rls_and_rpc.sql.
-- Safe & idempotent: keeps security allowlist (allowed_emails) cleanly separated
-- from user-editable personal profile data (account_profiles).

-- 1. Account Profiles table
create table if not exists public.account_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null default '',
  bio text,
  avatar_path text,
  avatar_url text,
  -- Default ON for Family Vault uploads; Private Space & per-document rules ALWAYS override this!
  show_uploads_on_profile boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint account_profiles_email_lowercase check (email = lower(email)),
  constraint account_profiles_name_length check (length(trim(display_name)) <= 80),
  constraint account_profiles_bio_length check (bio is null or length(trim(bio)) <= 200)
);

create index if not exists idx_account_profiles_email on public.account_profiles (lower(email));

alter table public.account_profiles enable row level security;
revoke all on table public.account_profiles from public, anon, authenticated;
grant select, insert, update on table public.account_profiles to authenticated;

drop policy if exists account_profiles_select_allowed on public.account_profiles;
create policy account_profiles_select_allowed
  on public.account_profiles for select to authenticated
  using ((select private.is_allowed_user()));

drop policy if exists account_profiles_insert_self on public.account_profiles;
create policy account_profiles_insert_self
  on public.account_profiles for insert to authenticated
  with check (
    (select private.is_allowed_user())
    and user_id = (select auth.uid())
    and lower(email) = (select private.current_user_email())
  );

drop policy if exists account_profiles_update_self on public.account_profiles;
create policy account_profiles_update_self
  on public.account_profiles for update to authenticated
  using (
    (select private.is_allowed_user())
    and user_id = (select auth.uid())
  )
  with check (
    (select private.is_allowed_user())
    and user_id = (select auth.uid())
    and lower(email) = (select private.current_user_email())
  );

drop trigger if exists trg_account_profiles_updated_at on public.account_profiles;
create trigger trg_account_profiles_updated_at
  before update on public.account_profiles
  for each row execute function private.set_updated_at();

-- 2. Allow owners to upload/replace/delete their own avatar under medical-docs/avatars/<uid>/...
--    and allow authenticated family members to view avatars.
drop policy if exists medical_docs_avatar_select on storage.objects;
create policy medical_docs_avatar_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) = 'avatars'
    and (select private.is_allowed_user())
  );

drop policy if exists medical_docs_avatar_insert_self on storage.objects;
create policy medical_docs_avatar_insert_self
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) = 'avatars'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and (select private.is_allowed_user())
  );

drop policy if exists medical_docs_avatar_update_self on storage.objects;
create policy medical_docs_avatar_update_self
  on storage.objects for update to authenticated
  using (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) = 'avatars'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and (select private.is_allowed_user())
  );

drop policy if exists medical_docs_avatar_delete_self on storage.objects;
create policy medical_docs_avatar_delete_self
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) = 'avatars'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and (select private.is_allowed_user())
  );

-- 3. Directory RPC combining allowlist + account profiles (shows invited accounts even before first login)
create or replace function public.list_account_profiles()
returns table (
  user_id uuid,
  email text,
  display_name text,
  bio text,
  avatar_path text,
  avatar_url text,
  show_uploads_on_profile boolean,
  role text,
  can_create_space boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(ap.user_id, u.id) as user_id,
    ae.email,
    coalesce(
      nullif(trim(ap.display_name), ''),
      case when lower(trim(coalesce(ae.label, ''))) = 'family' then null else nullif(trim(ae.label), '') end,
      nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
      ''
    ) as display_name,
    ap.bio,
    ap.avatar_path,
    coalesce(
      nullif(trim(ap.avatar_url), ''),
      nullif(trim(coalesce(u.raw_user_meta_data ->> 'avatar_url', '')), ''),
      nullif(trim(coalesce(u.raw_user_meta_data ->> 'picture', '')), '')
    ) as avatar_url,
    coalesce(ap.show_uploads_on_profile, true) as show_uploads_on_profile,
    ae.role,
    ae.can_create_space
  from public.allowed_emails ae
  left join auth.users u on lower(u.email) = lower(ae.email)
  left join public.account_profiles ap on ap.user_id = u.id or lower(ap.email) = lower(ae.email)
  where (select private.is_allowed_user())
  order by ae.role asc, lower(ae.email) asc;
$$;

revoke all on function public.list_account_profiles() from public, anon;
grant execute on function public.list_account_profiles() to authenticated;

-- 4. Scoped profile document loader — strictly enforced in Postgres!
--    Returns documents uploaded by p_target_user_id ONLY when:
--      a) viewer is allowed AND not trashed (deleted_at is null)
--      b) viewer passes private.can_access_document(...) (respects Private Spaces & Only me / Choose people!)
--      c) viewer is the owner, OR owner has show_uploads_on_profile = true
--         (and for non-default Private Spaces, members of that space can still view shared space docs)
create or replace function public.list_profile_documents(p_target_user_id uuid)
returns setof public.documents
language sql
stable
security definer
set search_path = ''
as $$
  select d.*
  from public.documents d
  left join public.account_profiles ap on ap.user_id = p_target_user_id
  left join public.spaces s on s.id = d.space_id
  where (select private.is_allowed_user())
    and d.deleted_at is null
    and d.created_by = p_target_user_id
    and (select private.can_access_document(d.space_id, d.created_by, d.shared_with_emails))
    and (
      p_target_user_id = (select auth.uid())
      or coalesce(ap.show_uploads_on_profile, true) = true
      or (s.id is not null and s.is_default = false)
    )
  order by d.doc_date desc nulls last, d.created_at desc
  limit 200;
$$;

revoke all on function public.list_profile_documents(uuid) from public, anon;
grant execute on function public.list_profile_documents(uuid) to authenticated;

-- 5. Keep allowed_emails.label in sync when a user updates their display_name via RPC
create or replace function public.update_my_display_name(p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := trim(coalesce(p_name, ''));
  v_email text := (select private.current_user_email());
  v_uid uuid := (select auth.uid());
begin
  if not (select private.is_allowed_user()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if length(v_clean) < 1 or length(v_clean) > 80 then
    raise exception 'Name must be between 1 and 80 characters';
  end if;

  update public.allowed_emails
  set label = v_clean
  where lower(email) = v_email;

  insert into public.account_profiles (user_id, email, display_name, show_uploads_on_profile)
  values (v_uid, v_email, v_clean, true)
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        email = excluded.email;

  return v_clean;
end;
$$;

revoke all on function public.update_my_display_name(text) from public, anon;
grant execute on function public.update_my_display_name(text) to authenticated;
