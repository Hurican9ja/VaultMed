-- VaultMed Phase 8 — Privacy-Focused Family Spaces & Per-Document Sharing
-- Run in Supabase SQL Editor AFTER 0006_push_notifications.sql.
-- Safe & idempotent: preserves all existing family records in the default Family Vault space.

-- 1. Let the Admin grant "can create own private space" per account
alter table public.allowed_emails
  add column if not exists can_create_space boolean not null default false;

-- Admins can always create spaces
update public.allowed_emails
set can_create_space = true
where role = 'admin';

-- 2. Spaces table (Main shared Family Vault + optional private user-created spaces)
create table if not exists public.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid references auth.users(id) on delete set null,
  owner_email text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint spaces_name_not_empty check (length(trim(name)) between 1 and 80),
  constraint spaces_owner_email_lowercase check (owner_email = lower(owner_email))
);

create unique index if not exists idx_spaces_single_default
  on public.spaces (is_default)
  where is_default = true;

create index if not exists idx_spaces_owner_id on public.spaces (owner_id);

-- Ensure the default shared Family Vault space exists
insert into public.spaces (name, owner_email, is_default)
select
  'Family Vault',
  coalesce((select lower(email) from public.allowed_emails where role = 'admin' order by created_at asc limit 1), 'admin@vaultmed.app'),
  true
where not exists (select 1 from public.spaces where is_default = true);

-- 3. Space members table (who can access a private space)
create table if not exists public.space_members (
  space_id uuid not null references public.spaces(id) on delete cascade,
  email text not null,
  role text not null default 'viewer' check (role in ('owner', 'editor', 'viewer')),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (space_id, email),
  constraint space_members_email_lowercase check (email = lower(email))
);

create index if not exists idx_space_members_email on public.space_members (lower(email));

-- 4. Attach space_id to members, documents, and medicines (+ per-document share list)
alter table public.members
  add column if not exists space_id uuid references public.spaces(id) on delete restrict;

alter table public.documents
  add column if not exists space_id uuid references public.spaces(id) on delete restrict,
  add column if not exists shared_with_emails text[];

alter table public.medicines
  add column if not exists space_id uuid references public.spaces(id) on delete restrict;

-- Backfill existing records into the default shared Family Vault space
do $$
declare
  v_default_space uuid;
begin
  select id into v_default_space from public.spaces where is_default = true limit 1;
  if v_default_space is not null then
    update public.members set space_id = v_default_space where space_id is null;
    update public.documents set space_id = v_default_space where space_id is null;
    update public.medicines set space_id = v_default_space where space_id is null;
  end if;
end $$;

create index if not exists idx_members_space_id on public.members (space_id);
create index if not exists idx_documents_space_id on public.documents (space_id, doc_date desc nulls last);
create index if not exists idx_medicines_space_id on public.medicines (space_id);
create index if not exists idx_documents_shared_with on public.documents using gin (shared_with_emails);

-- 5. Security helper functions (non-exposed private schema, search_path = '')
create or replace function private.current_user_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(coalesce((select auth.jwt()) ->> 'email', ''));
$$;

revoke all on function private.current_user_email() from public, anon;
grant execute on function private.current_user_email() to authenticated;

create or replace function private.can_create_space()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_allowed_user())
    and exists (
      select 1
      from public.allowed_emails ae
      where lower(ae.email) = (select private.current_user_email())
        and (ae.role = 'admin' or ae.can_create_space = true)
    );
$$;

revoke all on function private.can_create_space() from public, anon;
grant execute on function private.can_create_space() to authenticated;

create or replace function private.is_space_owner(p_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_allowed_user())
    and exists (
      select 1
      from public.spaces s
      where s.id = p_space_id
        and (
          s.owner_id = (select auth.uid())
          or (s.owner_id is null and lower(s.owner_email) = (select private.current_user_email()))
          or (s.is_default = true and (select private.is_admin_user()))
        )
    );
$$;

revoke all on function private.is_space_owner(uuid) from public, anon;
grant execute on function private.is_space_owner(uuid) to authenticated;

create or replace function private.can_access_space(p_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_allowed_user())
    and (
      p_space_id is null
      or exists (
        select 1
        from public.spaces s
        where s.id = p_space_id
          and (
            s.is_default = true
            or s.owner_id = (select auth.uid())
            or lower(s.owner_email) = (select private.current_user_email())
            or exists (
              select 1
              from public.space_members sm
              where sm.space_id = s.id
                and lower(sm.email) = (select private.current_user_email())
            )
          )
      )
    );
$$;

revoke all on function private.can_access_space(uuid) from public, anon;
grant execute on function private.can_access_space(uuid) to authenticated;

create or replace function private.can_edit_space(p_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_allowed_user())
    and (
      p_space_id is null
      or exists (
        select 1
        from public.spaces s
        where s.id = p_space_id
          and (
            s.is_default = true
            or s.owner_id = (select auth.uid())
            or lower(s.owner_email) = (select private.current_user_email())
            or exists (
              select 1
              from public.space_members sm
              where sm.space_id = s.id
                and lower(sm.email) = (select private.current_user_email())
                and sm.role in ('owner', 'editor')
            )
          )
      )
    );
$$;

revoke all on function private.can_edit_space(uuid) from public, anon;
grant execute on function private.can_edit_space(uuid) to authenticated;

create or replace function private.can_access_document(
  p_space_id uuid,
  p_created_by uuid,
  p_shared_with text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.can_access_space(p_space_id))
    and (
      p_shared_with is null
      or p_created_by = (select auth.uid())
      or (select private.is_space_owner(p_space_id))
      or exists (
        select 1
        from unnest(p_shared_with) e
        where lower(e) = (select private.current_user_email())
      )
    );
$$;

revoke all on function private.can_access_document(uuid, uuid, text[]) from public, anon;
grant execute on function private.can_access_document(uuid, uuid, text[]) to authenticated;

-- Helper: allows allowlisted members to see basic email+label directory when sharing
-- (never exposes role mutation; strictly read-only for allowed users)
create or replace function public.list_family_directory()
returns table (
  email text,
  label text
)
language sql
stable
security definer
set search_path = ''
as $$
  select ae.email, ae.label
  from public.allowed_emails ae
  where (select private.is_allowed_user())
  order by ae.email asc;
$$;

revoke all on function public.list_family_directory() from public, anon;
grant execute on function public.list_family_directory() to authenticated;

-- 6. RLS for public.spaces
alter table public.spaces enable row level security;
revoke all on table public.spaces from public, anon, authenticated;
grant select, insert, update, delete on table public.spaces to authenticated;

drop policy if exists spaces_select_accessible on public.spaces;
create policy spaces_select_accessible
  on public.spaces for select to authenticated
  using ((select private.can_access_space(id)));

drop policy if exists spaces_insert_authorized on public.spaces;
create policy spaces_insert_authorized
  on public.spaces for insert to authenticated
  with check (
    (select private.can_create_space())
    and is_default = false
    and owner_id = (select auth.uid())
    and lower(owner_email) = (select private.current_user_email())
  );

drop policy if exists spaces_update_owner on public.spaces;
create policy spaces_update_owner
  on public.spaces for update to authenticated
  using ((select private.is_space_owner(id)))
  with check (
    (select private.is_space_owner(id))
    and (is_default = false or (select private.is_admin_user()))
  );

drop policy if exists spaces_delete_owner on public.spaces;
create policy spaces_delete_owner
  on public.spaces for delete to authenticated
  using (is_default = false and (select private.is_space_owner(id)));

drop trigger if exists trg_spaces_updated_at on public.spaces;
create trigger trg_spaces_updated_at
  before update on public.spaces
  for each row execute function private.set_updated_at();

-- 7. RLS for public.space_members
alter table public.space_members enable row level security;
revoke all on table public.space_members from public, anon, authenticated;
grant select, insert, update, delete on table public.space_members to authenticated;

drop policy if exists space_members_select on public.space_members;
create policy space_members_select
  on public.space_members for select to authenticated
  using (
    (select private.is_space_owner(space_id))
    or lower(email) = (select private.current_user_email())
  );

drop policy if exists space_members_insert_owner on public.space_members;
create policy space_members_insert_owner
  on public.space_members for insert to authenticated
  with check (
    (select private.is_space_owner(space_id))
    and role in ('editor', 'viewer')
  );

drop policy if exists space_members_update_owner on public.space_members;
create policy space_members_update_owner
  on public.space_members for update to authenticated
  using ((select private.is_space_owner(space_id)))
  with check (
    (select private.is_space_owner(space_id))
    and role in ('editor', 'viewer')
  );

drop policy if exists space_members_delete_owner on public.space_members;
create policy space_members_delete_owner
  on public.space_members for delete to authenticated
  using ((select private.is_space_owner(space_id)));

-- 8. Tighten RLS on members, documents, and medicines to respect Spaces & Per-Doc Sharing
drop policy if exists members_select_allowed on public.members;
create policy members_select_allowed
  on public.members for select to authenticated
  using ((select private.can_access_space(space_id)));

drop policy if exists members_insert_allowed on public.members;
create policy members_insert_allowed
  on public.members for insert to authenticated
  with check ((select private.can_edit_space(space_id)));

drop policy if exists members_update_allowed on public.members;
create policy members_update_allowed
  on public.members for update to authenticated
  using ((select private.can_edit_space(space_id)))
  with check ((select private.can_edit_space(space_id)));

drop policy if exists members_delete_allowed on public.members;
create policy members_delete_allowed
  on public.members for delete to authenticated
  using ((select private.can_edit_space(space_id)));

drop policy if exists documents_select_allowed on public.documents;
create policy documents_select_allowed
  on public.documents for select to authenticated
  using ((select private.can_access_document(space_id, created_by, shared_with_emails)));

drop policy if exists documents_insert_allowed on public.documents;
create policy documents_insert_allowed
  on public.documents for insert to authenticated
  with check (
    (select private.can_edit_space(space_id))
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists documents_update_allowed on public.documents;
create policy documents_update_allowed
  on public.documents for update to authenticated
  using (
    (select private.can_edit_space(space_id))
    and (
      shared_with_emails is null
      or created_by = (select auth.uid())
      or (select private.is_space_owner(space_id))
    )
  )
  with check ((select private.can_edit_space(space_id)));

drop policy if exists documents_delete_allowed on public.documents;
create policy documents_delete_allowed
  on public.documents for delete to authenticated
  using (
    (select private.can_edit_space(space_id))
    and (
      shared_with_emails is null
      or created_by = (select auth.uid())
      or (select private.is_space_owner(space_id))
    )
  );

drop policy if exists medicines_select_allowed on public.medicines;
create policy medicines_select_allowed
  on public.medicines for select to authenticated
  using ((select private.can_access_space(space_id)));

drop policy if exists medicines_insert_allowed on public.medicines;
create policy medicines_insert_allowed
  on public.medicines for insert to authenticated
  with check ((select private.can_edit_space(space_id)));

drop policy if exists medicines_update_allowed on public.medicines;
create policy medicines_update_allowed
  on public.medicines for update to authenticated
  using ((select private.can_edit_space(space_id)))
  with check ((select private.can_edit_space(space_id)));

drop policy if exists medicines_delete_allowed on public.medicines;
create policy medicines_delete_allowed
  on public.medicines for delete to authenticated
  using ((select private.can_edit_space(space_id)));

-- 9. Enforce Space & Per-Doc Sharing on private medical-docs Storage files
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
      exists (
        select 1
        from public.documents d
        where d.files @> jsonb_build_array(jsonb_build_object('path', p_object_name))
          and (select private.can_access_document(d.space_id, d.created_by, d.shared_with_emails))
      )
      or exists (
        select 1
        from public.medicines med
        where med.strip_photo_path = p_object_name
          and (select private.can_access_space(med.space_id))
      )
      or (
        -- Allow access to freshly uploaded objects not yet attached to a DB row
        not exists (
          select 1 from public.documents d
          where d.files @> jsonb_build_array(jsonb_build_object('path', p_object_name))
        )
        and not exists (
          select 1 from public.medicines med
          where med.strip_photo_path = p_object_name
        )
        and (
          split_part(p_object_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or (select private.can_access_space(split_part(p_object_name, '/', 1)::uuid))
        )
      )
    );
$$;

revoke all on function private.can_access_storage_object(text) from public, anon;
grant execute on function private.can_access_storage_object(text) to authenticated;

drop policy if exists medical_docs_select_allowed on storage.objects;
create policy medical_docs_select_allowed
  on storage.objects for select to authenticated
  using (bucket_id = 'medical-docs' and (select private.can_access_storage_object(name)));

drop policy if exists medical_docs_delete_allowed on storage.objects;
create policy medical_docs_delete_allowed
  on storage.objects for delete to authenticated
  using (bucket_id = 'medical-docs' and (select private.can_access_storage_object(name)));
