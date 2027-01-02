-- 0013_security_hardening.sql
-- Hardens Storage RLS, document ownership integrity, access_requests WITH CHECK,
-- and adds an immutable admin_audit_logs table populated exclusively by triggers.

-- 1. STORAGE: Prevent any allowlisted user from overwriting/deleting another user's
--    private documents or avatars. Generic medical-docs policies exclude avatars/.
drop policy if exists medical_docs_insert_allowed on storage.objects;
create policy medical_docs_insert_allowed
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) <> 'avatars'
    and (select private.is_allowed_user())
  );

drop policy if exists medical_docs_update_allowed on storage.objects;
create policy medical_docs_update_allowed
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) <> 'avatars'
    and (select private.can_access_storage_object(objects.name))
  )
  with check (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) <> 'avatars'
    and (select private.can_access_storage_object(objects.name))
  );

drop policy if exists medical_docs_delete_allowed on storage.objects;
create policy medical_docs_delete_allowed
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'medical-docs'
    and split_part(name, '/', 1) <> 'avatars'
    and (select private.can_access_storage_object(objects.name))
  );

-- 2. DOCUMENTS: Strengthen UPDATE WITH CHECK and prevent non-admins from spoofing
--    created_by or moving a document into a space they cannot edit.
drop policy if exists documents_update_allowed on public.documents;
create policy documents_update_allowed
  on public.documents
  for update
  to authenticated
  using (
    (select private.is_allowed_user())
    and (
      visibility = 'public'
      or created_by = (select auth.uid())
      or (select private.is_space_owner(space_id))
      or (select private.is_admin_user())
    )
  )
  with check (
    (select private.is_allowed_user())
    and (
      visibility = 'public'
      or created_by = (select auth.uid())
      or (select private.is_space_owner(space_id))
      or (select private.is_admin_user())
    )
  );

create or replace function private.prevent_doc_ownership_spoof()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Allow server-side/service-role migrations and admins
  if (select auth.uid()) is null or (select private.is_admin_user()) then
    return new;
  end if;

  -- Prevent reassigning document ownership to another user
  if new.created_by is distinct from old.created_by then
    raise exception 'Cannot change document owner.' using errcode = '42501';
  end if;

  -- Prevent moving a document into a space the caller does not own or edit
  if new.space_id is distinct from old.space_id
     and not (select private.can_edit_space(new.space_id)) then
    raise exception 'Cannot move document into a space you cannot edit.' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.prevent_doc_ownership_spoof() from public, anon, authenticated;

drop trigger if exists trg_prevent_doc_ownership_spoof on public.documents;
create trigger trg_prevent_doc_ownership_spoof
  before update on public.documents
  for each row
  execute function private.prevent_doc_ownership_spoof();

-- 3. ACCESS REQUESTS: Ensure WITH CHECK also enforces verified authenticated user.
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
    (select private.is_verified_authenticated_user())
    and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    and status = 'pending'
  );

-- 4. IMMUTABLE ADMIN AUDIT LOG: Admin SELECT only; written strictly by triggers.
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  actor_email text,
  action text not null,
  target_table text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created_at
  on public.admin_audit_logs (created_at desc);

alter table public.admin_audit_logs enable row level security;

revoke insert, update, delete on public.admin_audit_logs from anon, authenticated;
grant select on public.admin_audit_logs to authenticated;

drop policy if exists admin_audit_logs_select_admin on public.admin_audit_logs;
create policy admin_audit_logs_select_admin
  on public.admin_audit_logs
  for select
  to authenticated
  using ((select private.is_admin_user()));

create or replace function private.log_admin_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_uid uuid := (select auth.uid());
  v_actor_email text := lower(coalesce((select auth.jwt()) ->> 'email', ''));
  v_action text;
  v_target_id text;
  v_details jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'allowed_emails' then
    v_action := 'allowed_emails.' || lower(tg_op);
    if tg_op = 'INSERT' then
      v_target_id := new.email;
      v_details := jsonb_build_object('role', new.role, 'can_create_space', new.can_create_space);
    elsif tg_op = 'UPDATE' then
      v_target_id := new.email;
      v_details := jsonb_build_object(
        'old_role', old.role, 'new_role', new.role,
        'old_can_create_space', old.can_create_space, 'new_can_create_space', new.can_create_space
      );
    else
      v_target_id := old.email;
      v_details := jsonb_build_object('old_role', old.role);
    end if;
  elsif tg_table_name = 'access_requests' then
    if tg_op = 'UPDATE' and new.status is not distinct from old.status then
      return new;
    end if;
    v_action := 'access_requests.' || lower(tg_op);
    v_target_id := coalesce(new.email, old.email);
    v_details := jsonb_build_object('old_status', case when tg_op <> 'INSERT' then old.status else null end,
                                    'new_status', case when tg_op <> 'DELETE' then new.status else null end);
  elsif tg_table_name = 'members' then
    if tg_op = 'UPDATE'
       and new.linked_user_id is not distinct from old.linked_user_id
       and new.link_requested_by is not distinct from old.link_requested_by then
      return new;
    end if;
    v_action := 'members.' || lower(tg_op);
    v_target_id := coalesce(new.id::text, old.id::text);
    v_details := jsonb_build_object(
      'old_linked_user_id', case when tg_op <> 'INSERT' then old.linked_user_id else null end,
      'new_linked_user_id', case when tg_op <> 'DELETE' then new.linked_user_id else null end,
      'link_requested_by', case when tg_op <> 'DELETE' then new.link_requested_by else null end
    );
  end if;

  insert into public.admin_audit_logs (actor_user_id, actor_email, action, target_table, target_id, details)
  values (v_actor_uid, nullif(v_actor_email, ''), coalesce(v_action, tg_op), tg_table_name, v_target_id, v_details);

  return coalesce(new, old);
end;
$$;

revoke all on function private.log_admin_action() from public, anon, authenticated;

drop trigger if exists trg_audit_allowed_emails on public.allowed_emails;
create trigger trg_audit_allowed_emails
  after insert or update or delete on public.allowed_emails
  for each row execute function private.log_admin_action();

drop trigger if exists trg_audit_access_requests on public.access_requests;
create trigger trg_audit_access_requests
  after update or delete on public.access_requests
  for each row execute function private.log_admin_action();

drop trigger if exists trg_audit_members_links on public.members;
create trigger trg_audit_members_links
  after update or delete on public.members
  for each row execute function private.log_admin_action();
