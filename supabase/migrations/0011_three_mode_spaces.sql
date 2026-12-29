-- VaultMed Phase 11 — Simplified 3-Mode Privacy & Space System (Public / Space / Private)
-- Run in Supabase SQL Editor AFTER 0010_account_profiles.sql.
-- Safe & idempotent: backfills all existing records with zero data loss.

-- 1. Add visibility column to documents (default 'public')
alter table public.documents
  add column if not exists visibility text not null default 'public';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'documents_visibility_valid'
  ) then
    alter table public.documents
      add constraint documents_visibility_valid
      check (visibility in ('public', 'space', 'private'));
  end if;
end $$;

create index if not exists idx_documents_visibility on public.documents (visibility);
create index if not exists idx_documents_created_by_visibility on public.documents (created_by, visibility)
  where deleted_at is null;

-- 2. Add default_visibility & personal_space_id to account_profiles
alter table public.account_profiles
  add column if not exists default_visibility text not null default 'public',
  add column if not exists personal_space_id uuid references public.spaces(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'account_profiles_default_visibility_valid'
  ) then
    alter table public.account_profiles
      add constraint account_profiles_default_visibility_valid
      check (default_visibility in ('public', 'space', 'private'));
  end if;
end $$;

-- 3. Backfill existing documents into the 3 modes cleanly
update public.documents d
set visibility = case
  when d.shared_with_emails is not null and cardinality(d.shared_with_emails) = 0 then 'private'
  when d.shared_with_emails is not null and cardinality(d.shared_with_emails) > 0 then 'space'
  when exists (
    select 1 from public.spaces s where s.id = d.space_id and s.is_default = false
  ) then 'space'
  else 'public'
end
where d.visibility = 'public'
  and (
    d.shared_with_emails is not null
    or exists (
      select 1 from public.spaces s where s.id = d.space_id and s.is_default = false
    )
  );

-- Backfill personal_space_id for users who already created a private space
update public.account_profiles ap
set personal_space_id = (
  select s.id
  from public.spaces s
  where s.is_default = false
    and (s.owner_id = ap.user_id or lower(s.owner_email) = lower(ap.email))
  order by s.created_at asc
  limit 1
)
where ap.personal_space_id is null;

-- 4. Authoritative visibility check helper (enforced on BOTH documents AND storage.objects)
create or replace function private.can_access_document_v2(
  p_space_id uuid,
  p_created_by uuid,
  p_shared_with text[],
  p_visibility text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_allowed_user())
    and (
      -- Uploader always sees their own documents in every mode
      (p_created_by is not null and p_created_by = (select auth.uid()))
      -- Mode 1: Public — visible to everyone allowed on VaultMed
      or coalesce(p_visibility, 'public') = 'public' and (
        p_shared_with is null
        or exists (
          select 1 from unnest(p_shared_with) e
          where lower(e) = (select private.current_user_email())
        )
      )
      -- Mode 2: Space — visible only to members of the space (or explicitly shared emails)
      or (
        p_visibility = 'space'
        and (
          (p_space_id is not null and exists (
            select 1 from public.spaces s
            where s.id = p_space_id
              and s.is_default = false
              and (
                s.owner_id = (select auth.uid())
                or lower(s.owner_email) = (select private.current_user_email())
                or exists (
                  select 1 from public.space_members sm
                  where sm.space_id = s.id
                    and lower(sm.email) = (select private.current_user_email())
                )
              )
          ))
          or (p_shared_with is not null and exists (
            select 1 from unnest(p_shared_with) e
            where lower(e) = (select private.current_user_email())
          ))
        )
      )
      -- Mode 3: Private — owner only (already matched by first branch)
    );
$$;

revoke all on function private.can_access_document_v2(uuid, uuid, text[], text) from public, anon;
grant execute on function private.can_access_document_v2(uuid, uuid, text[], text) to authenticated;

-- Update documents RLS policies to use can_access_document_v2
drop policy if exists documents_select_allowed on public.documents;
create policy documents_select_allowed
  on public.documents for select to authenticated
  using ((select private.can_access_document_v2(space_id, created_by, shared_with_emails, visibility)));

drop policy if exists documents_insert_allowed on public.documents;
create policy documents_insert_allowed
  on public.documents for insert to authenticated
  with check (
    (select private.is_allowed_user())
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists documents_update_allowed on public.documents;
create policy documents_update_allowed
  on public.documents for update to authenticated
  using (
    (select private.is_allowed_user())
    and (
      visibility = 'public'
      or created_by = (select auth.uid())
      or (select private.is_space_owner(space_id))
    )
  )
  with check ((select private.is_allowed_user()));

drop policy if exists documents_delete_allowed on public.documents;
create policy documents_delete_allowed
  on public.documents for delete to authenticated
  using (
    (select private.is_allowed_user())
    and (
      visibility = 'public'
      or created_by = (select auth.uid())
      or (select private.is_space_owner(space_id))
    )
  );

-- Update Storage object access check to enforce visibility = public / space / private
create or replace function private.can_access_storage_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_allowed_user())
    and (
      -- Own avatars + family avatars
      split_part(p_object_name, '/', 1) = 'avatars'
      or exists (
        select 1
        from public.documents d
        where d.files @> jsonb_build_array(jsonb_build_object('path', p_object_name))
          and (select private.can_access_document_v2(d.space_id, d.created_by, d.shared_with_emails, d.visibility))
      )
      or exists (
        select 1
        from public.medicines med
        where med.strip_photo_path = p_object_name
          and (select private.can_access_space(med.space_id))
      )
      or (
        -- Freshly uploaded object not yet linked to a DB row
        not exists (
          select 1 from public.documents d
          where d.files @> jsonb_build_array(jsonb_build_object('path', p_object_name))
        )
        and not exists (
          select 1 from public.medicines med
          where med.strip_photo_path = p_object_name
        )
      )
    );
$$;

revoke all on function private.can_access_storage_object(text) from public, anon;
grant execute on function private.can_access_storage_object(text) to authenticated;

-- 5. Atomic RPC: set caller's default upload mode (Public / Space / Private),
--    sync their single personal space's members, and optionally move existing uploads.
create or replace function public.set_my_upload_mode(
  p_mode text,
  p_space_members text[] default '{}',
  p_apply_existing boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_user_email());
  v_display_name text;
  v_default_space uuid;
  v_personal_space uuid;
  v_member_email text;
  v_clean_members text[] := '{}';
  v_updated_docs integer := 0;
begin
  if not (select private.is_allowed_user()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_mode not in ('public', 'space', 'private') then
    raise exception 'Invalid mode. Choose public, space, or private.' using errcode = '22023';
  end if;

  select id into v_default_space from public.spaces where is_default = true limit 1;

  -- Ensure caller has an account_profiles row
  select ap.personal_space_id, nullif(trim(ap.display_name), '')
    into v_personal_space, v_display_name
  from public.account_profiles ap
  where ap.user_id = v_uid;

  if v_personal_space is null then
    select s.id into v_personal_space
    from public.spaces s
    where s.is_default = false
      and (s.owner_id = v_uid or lower(s.owner_email) = v_email)
    order by s.created_at asc
    limit 1;
  end if;

  -- Switching into Space mode requires admin permission (can_create_space = true)
  -- unless the user already owns a personal space and is just managing its members.
  if p_mode = 'space' and not (select private.can_create_space()) and v_personal_space is null then
    raise exception 'Ask the family admin to turn on Space permission for your account first.'
      using errcode = '42501';
  end if;

  -- Create personal space lazily when first choosing Space mode
  if p_mode = 'space' and v_personal_space is null then
    select coalesce(v_display_name, nullif(trim(ae.label), ''), split_part(v_email, '@', 1))
      into v_display_name
    from public.allowed_emails ae
    where lower(ae.email) = v_email;

    insert into public.spaces (name, owner_id, owner_email, is_default)
    values (left(coalesce(v_display_name, 'My') || '''s Space', 80), v_uid, v_email, false)
    returning id into v_personal_space;
  end if;

  -- Sync personal space members whenever p_space_members is provided and user owns a space
  if p_mode = 'space' and v_personal_space is not null then
    if p_space_members is not null then
      foreach v_member_email in array p_space_members loop
        v_member_email := lower(trim(coalesce(v_member_email, '')));
        if v_member_email <> '' and v_member_email <> v_email and not (v_member_email = any(v_clean_members)) then
          v_clean_members := array_append(v_clean_members, v_member_email);
        end if;
      end loop;
    end if;

    delete from public.space_members
    where space_id = v_personal_space
      and not (lower(email) = any(v_clean_members));

    foreach v_member_email in array v_clean_members loop
      insert into public.space_members (space_id, email, role, added_by)
      values (v_personal_space, v_member_email, 'viewer', v_uid)
      on conflict (space_id, email) do nothing;
    end loop;
  end if;

  insert into public.account_profiles (user_id, email, display_name, default_visibility, personal_space_id)
  values (v_uid, v_email, coalesce(v_display_name, ''), p_mode, v_personal_space)
  on conflict (user_id) do update
    set default_visibility = excluded.default_visibility,
        personal_space_id = coalesce(excluded.personal_space_id, public.account_profiles.personal_space_id);

  -- Optionally move ALL of the user's existing uploaded docs to this new mode
  if p_apply_existing then
    if p_mode = 'public' then
      update public.documents
      set visibility = 'public',
          space_id = v_default_space,
          shared_with_emails = null
      where created_by = v_uid
        and deleted_at is null;
    elsif p_mode = 'space' then
      update public.documents
      set visibility = 'space',
          space_id = v_personal_space,
          shared_with_emails = null
      where created_by = v_uid
        and deleted_at is null;
    else
      update public.documents
      set visibility = 'private',
          shared_with_emails = '{}'::text[]
      where created_by = v_uid
        and deleted_at is null;
    end if;
    get diagnostics v_updated_docs = row_count;
  end if;

  return jsonb_build_object(
    'mode', p_mode,
    'personal_space_id', v_personal_space,
    'member_count', cardinality(v_clean_members),
    'updated_docs', v_updated_docs
  );
end;
$$;

revoke all on function public.set_my_upload_mode(text, text[], boolean) from public, anon;
grant execute on function public.set_my_upload_mode(text, text[], boolean) to authenticated;

-- 6. Atomic RPC: flip visibility of one or multiple documents owned by the caller
--    (used on Your Profile page: Make Public / Move to Space / Make Private)
create or replace function public.set_documents_visibility(
  p_doc_ids uuid[],
  p_visibility text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_user_email());
  v_default_space uuid;
  v_personal_space uuid;
  v_display_name text;
  v_count integer := 0;
begin
  if not (select private.is_allowed_user()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_visibility not in ('public', 'space', 'private') then
    raise exception 'Invalid visibility.' using errcode = '22023';
  end if;

  if p_doc_ids is null or cardinality(p_doc_ids) = 0 then
    return 0;
  end if;

  select id into v_default_space from public.spaces where is_default = true limit 1;

  if p_visibility = 'space' then
    select ap.personal_space_id, nullif(trim(ap.display_name), '')
      into v_personal_space, v_display_name
    from public.account_profiles ap
    where ap.user_id = v_uid;

    if v_personal_space is null then
      select s.id into v_personal_space
      from public.spaces s
      where s.is_default = false
        and (s.owner_id = v_uid or lower(s.owner_email) = v_email)
      order by s.created_at asc
      limit 1;
    end if;

    if v_personal_space is null then
      if not (select private.can_create_space()) then
        raise exception 'Ask the family admin to turn on Space permission for your account first.'
          using errcode = '42501';
      end if;
      insert into public.spaces (name, owner_id, owner_email, is_default)
      values (left(coalesce(v_display_name, split_part(v_email, '@', 1)) || '''s Space', 80), v_uid, v_email, false)
      returning id into v_personal_space;

      update public.account_profiles set personal_space_id = v_personal_space where user_id = v_uid;
    end if;

    update public.documents
    set visibility = 'space',
        space_id = v_personal_space,
        shared_with_emails = null
    where id = any(p_doc_ids)
      and created_by = v_uid;
  elsif p_visibility = 'public' then
    update public.documents
    set visibility = 'public',
        space_id = v_default_space,
        shared_with_emails = null
    where id = any(p_doc_ids)
      and created_by = v_uid;
  else
    update public.documents
    set visibility = 'private',
        shared_with_emails = '{}'::text[]
    where id = any(p_doc_ids)
      and created_by = v_uid;
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.set_documents_visibility(uuid[], text) from public, anon;
grant execute on function public.set_documents_visibility(uuid[], text) to authenticated;

-- 7. Update list_account_profiles() to include default_visibility & personal_space_id
drop function if exists public.list_account_profiles();
create function public.list_account_profiles()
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
    coalesce(ap.default_visibility, 'public') as default_visibility,
    ap.personal_space_id,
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

-- 8. Update list_profile_documents() to strictly enforce the 3 visibility modes
create or replace function public.list_profile_documents(p_target_user_id uuid)
returns setof public.documents
language sql
stable
security definer
set search_path = ''
as $$
  select d.*
  from public.documents d
  where (select private.is_allowed_user())
    and d.deleted_at is null
    and d.created_by = p_target_user_id
    and (select private.can_access_document_v2(d.space_id, d.created_by, d.shared_with_emails, d.visibility))
  order by d.doc_date desc nulls last, d.created_at desc
  limit 200;
$$;

revoke all on function public.list_profile_documents(uuid) from public, anon;
grant execute on function public.list_profile_documents(uuid) to authenticated;
