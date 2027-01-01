-- VaultMed Phase 12 — Link Accounts to Health Profiles, Link Requests & Duplicate Merge
-- Run in Supabase SQL Editor AFTER 0011_three_mode_spaces.sql.
-- Strictly additive & idempotent: zero data loss, zero breaking changes to live Web or Android v1.0.x.

-- 1. Link columns on public.members (1:1 optional link between Sign-in Account <-> Health Profile)
alter table public.members
  add column if not exists linked_user_id uuid references auth.users(id) on delete set null,
  add column if not exists link_requested_by uuid references auth.users(id) on delete set null,
  add column if not exists link_requested_at timestamptz;

-- One sign-in account links to at most one Health Profile (clean 1:1)
create unique index if not exists idx_members_linked_user_id_unique
  on public.members (linked_user_id)
  where linked_user_id is not null;

create index if not exists idx_members_link_requested_by
  on public.members (link_requested_by)
  where link_requested_by is not null;

-- 2. Refine members_select_allowed so a linked user always sees their own Health Profile
drop policy if exists members_select_allowed on public.members;
create policy members_select_allowed
  on public.members for select to authenticated
  using (
    (select private.can_access_space(space_id))
    or (linked_user_id is not null and linked_user_id = (select auth.uid()))
  );

-- 3. Admin-only: link or unlink an Account email <-> Health Profile cleanly
create or replace function public.admin_link_account_to_member(
  p_email text,
  p_member_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_target_uid uuid;
begin
  if not (select private.is_admin_user()) then
    raise exception 'Only family admins can link accounts to Health Profiles.'
      using errcode = '42501';
  end if;

  select u.id into v_target_uid
  from auth.users u
  where lower(u.email) = v_clean_email
  limit 1;

  if v_target_uid is null then
    raise exception 'That person has not signed in yet. Ask them to sign in once, or approve their link request later.'
      using errcode = '22023';
  end if;

  -- Clear any previous link held by this account so 1:1 stays valid
  update public.members
  set linked_user_id = null
  where linked_user_id = v_target_uid;

  if p_member_id is not null then
    -- Clear any prior pending request on target member and attach account
    update public.members
    set linked_user_id = v_target_uid,
        link_requested_by = null,
        link_requested_at = null
    where id = p_member_id;

    if not found then
      raise exception 'Health Profile not found.'
        using errcode = 'P0002';
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.admin_link_account_to_member(text, uuid) from public, anon;
grant execute on function public.admin_link_account_to_member(text, uuid) to authenticated;

-- 4. Member self-service: request to link an unlinked Health Profile ("That's me") — Admin approves!
create or replace function public.request_member_link(p_member_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not (select private.is_allowed_user()) then
    raise exception 'Your account is not approved yet.'
      using errcode = '42501';
  end if;

  -- Clear any previous pending request by this same user
  update public.members
  set link_requested_by = null,
      link_requested_at = null
  where link_requested_by = v_uid;

  -- Only allow requesting an unlinked Health Profile the user can access
  update public.members
  set link_requested_by = v_uid,
      link_requested_at = now()
  where id = p_member_id
    and linked_user_id is null
    and (select private.can_access_space(space_id));

  if not found then
    raise exception 'This Health Profile is already linked or unavailable.'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

revoke all on function public.request_member_link(uuid) from public, anon;
grant execute on function public.request_member_link(uuid) to authenticated;

-- 5. Admin approves or declines a pending Health Profile link request
create or replace function public.approve_member_link(
  p_member_id uuid,
  p_approve boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req_uid uuid;
begin
  if not (select private.is_admin_user()) then
    raise exception 'Only family admins can approve link requests.'
      using errcode = '42501';
  end if;

  select link_requested_by into v_req_uid
  from public.members
  where id = p_member_id;

  if v_req_uid is null then
    return false;
  end if;

  if p_approve then
    -- Ensure 1:1 uniqueness by unlinking any prior profile for v_req_uid
    update public.members
    set linked_user_id = null
    where linked_user_id = v_req_uid;

    update public.members
    set linked_user_id = v_req_uid,
        link_requested_by = null,
        link_requested_at = null
    where id = p_member_id;
  else
    update public.members
    set link_requested_by = null,
        link_requested_at = null
    where id = p_member_id;
  end if;

  return true;
end;
$$;

revoke all on function public.approve_member_link(uuid, boolean) from public, anon;
grant execute on function public.approve_member_link(uuid, boolean) to authenticated;

-- 6. Admin atomic duplicate Health Profile merge (moves ALL documents + medicines, zero data loss)
create or replace function public.merge_duplicate_members(
  p_source_id uuid,
  p_target_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_docs_moved integer := 0;
  v_meds_moved integer := 0;
  v_src_linked uuid;
  v_tgt_linked uuid;
begin
  if not (select private.is_admin_user()) then
    raise exception 'Only family admins can merge duplicate Health Profiles.'
      using errcode = '42501';
  end if;

  if p_source_id is null or p_target_id is null or p_source_id = p_target_id then
    raise exception 'Pick two different Health Profiles to merge.'
      using errcode = '22023';
  end if;

  select linked_user_id into v_src_linked from public.members where id = p_source_id;
  if not found then
    raise exception 'Source Health Profile not found.' using errcode = 'P0002';
  end if;

  select linked_user_id into v_tgt_linked from public.members where id = p_target_id;
  if not found then
    raise exception 'Target Health Profile not found.' using errcode = 'P0002';
  end if;

  update public.documents
  set member_id = p_target_id
  where member_id = p_source_id;
  get diagnostics v_docs_moved = row_count;

  update public.medicines
  set member_id = p_target_id
  where member_id = p_source_id;
  get diagnostics v_meds_moved = row_count;

  -- Preserve linked account if target didn't have one yet
  if v_tgt_linked is null and v_src_linked is not null then
    update public.members set linked_user_id = null where id = p_source_id;
    update public.members set linked_user_id = v_src_linked where id = p_target_id;
  end if;

  delete from public.members where id = p_source_id;

  return jsonb_build_object(
    'docs_moved', v_docs_moved,
    'meds_moved', v_meds_moved
  );
end;
$$;

revoke all on function public.merge_duplicate_members(uuid, uuid) from public, anon;
grant execute on function public.merge_duplicate_members(uuid, uuid) to authenticated;

-- 7. Additive companion directory RPC (keeps existing list_account_profiles() 100% compatible)
create or replace function public.list_account_directory()
returns table (
  user_id uuid,
  email text,
  display_name text,
  bio text,
  avatar_path text,
  avatar_url text,
  show_uploads_on_profile boolean,
  default_visibility text,
  personal_space_id uuid,
  role text,
  can_create_space boolean,
  linked_member_id uuid,
  linked_member_name text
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
    coalesce(ap.default_visibility, 'public') as default_visibility,
    ap.personal_space_id,
    ae.role,
    ae.can_create_space,
    lm.id as linked_member_id,
    lm.full_name as linked_member_name
  from public.allowed_emails ae
  left join auth.users u on lower(u.email) = lower(ae.email)
  left join public.account_profiles ap on ap.user_id = u.id or lower(ap.email) = lower(ae.email)
  left join public.members lm on lm.linked_user_id = coalesce(ap.user_id, u.id)
  where (select private.is_allowed_user())
  order by ae.role asc, lower(ae.email) asc;
$$;

revoke all on function public.list_account_directory() from public, anon;
grant execute on function public.list_account_directory() to authenticated;
