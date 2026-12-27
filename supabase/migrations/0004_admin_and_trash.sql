-- VaultMed Phase 4 — Admin Family Access Manager & 30-Day Soft-Delete Trash
-- Run this in Supabase SQL Editor AFTER 0001_phase1_init.sql and 0002_phase2_medicines.sql.
-- Safe & idempotent: can be re-run without breaking existing data.

-- 1. Defensive Phase 3 enrichment columns (in case 0003 was skipped)
alter table public.documents
  add column if not exists lab_values jsonb not null default '[]'::jsonb,
  add column if not exists follow_up_date date,
  add column if not exists ai_summary text,
  add column if not exists file_hashes text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'documents_lab_values_is_array'
  ) then
    alter table public.documents
      add constraint documents_lab_values_is_array check (jsonb_typeof(lab_values) = 'array');
  end if;
end $$;

alter table public.medicines
  add column if not exists strip_photo_size_bytes bigint;

-- 2. Admin roles on public.allowed_emails
alter table public.allowed_emails
  add column if not exists role text not null default 'member';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'allowed_emails_role_valid'
  ) then
    alter table public.allowed_emails
      add constraint allowed_emails_role_valid check (role in ('admin', 'member'));
  end if;
end $$;

-- Promote your own email to admin after running this migration:
--   insert into public.allowed_emails (email, label, role)
--   values ('your.email@gmail.com', 'Admin', 'admin')
--   on conflict (email) do update
--     set role = 'admin',
--         label = coalesce(public.allowed_emails.label, 'Admin');

-- Helper: checks if the current authenticated user is non-anonymous, email-verified,
-- and holds the 'admin' role in public.allowed_emails. Kept in non-exposed `private` schema.
create or replace function private.is_admin_user()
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
      join public.allowed_emails ae on lower(ae.email) = lower(u.email)
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and ae.role = 'admin'
    );
$$;

revoke all on function private.is_admin_user() from public, anon;
grant execute on function private.is_admin_user() to authenticated;

-- Grants & RLS policies for admin family access management
grant select, insert, update, delete on table public.allowed_emails to authenticated;

drop policy if exists allowed_emails_select_self on public.allowed_emails;
create policy allowed_emails_select_self
  on public.allowed_emails
  for select
  to authenticated
  using (
    (select private.is_admin_user())
    or (
      (select private.is_allowed_user())
      and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    )
  );

drop policy if exists allowed_emails_insert_admin on public.allowed_emails;
create policy allowed_emails_insert_admin
  on public.allowed_emails
  for insert
  to authenticated
  with check ((select private.is_admin_user()));

drop policy if exists allowed_emails_update_admin on public.allowed_emails;
create policy allowed_emails_update_admin
  on public.allowed_emails
  for update
  to authenticated
  using ((select private.is_admin_user()))
  with check ((select private.is_admin_user()));

drop policy if exists allowed_emails_delete_admin on public.allowed_emails;
create policy allowed_emails_delete_admin
  on public.allowed_emails
  for delete
  to authenticated
  using ((select private.is_admin_user()));

-- Prevent deleting or demoting the last remaining admin
create or replace function private.prevent_last_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin' then
    if tg_op = 'DELETE' then
      if not exists (
        select 1 from public.allowed_emails
        where role = 'admin' and email <> old.email
      ) then
        raise exception 'Cannot remove the last remaining admin.';
      end if;
    elsif tg_op = 'UPDATE' and new.role <> 'admin' then
      if not exists (
        select 1 from public.allowed_emails
        where role = 'admin' and email <> old.email
      ) then
        raise exception 'Cannot demote the last remaining admin.';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.prevent_last_admin_removal() from public, anon;

drop trigger if exists trg_allowed_emails_keep_admin on public.allowed_emails;
create trigger trg_allowed_emails_keep_admin
  before delete or update on public.allowed_emails
  for each row execute function private.prevent_last_admin_removal();

-- 3. 30-day Soft-Delete Trash columns & partial indexes
alter table public.documents
  add column if not exists deleted_at timestamptz;

alter table public.medicines
  add column if not exists deleted_at timestamptz;

create index if not exists idx_documents_active_date
  on public.documents (doc_date desc nulls last, created_at desc)
  where deleted_at is null;

create index if not exists idx_documents_deleted_at
  on public.documents (deleted_at desc)
  where deleted_at is not null;

create index if not exists idx_medicines_deleted_at
  on public.medicines (deleted_at desc)
  where deleted_at is not null;

-- 4. Update search RPCs to exclude soft-deleted (trashed) records
create or replace function public.search_documents(
  q text default null,
  p_member_id uuid default null,
  p_doc_type text default null,
  p_condition text default null,
  p_test text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  member_id uuid,
  member_name text,
  member_aliases text[],
  doc_type text,
  doc_date date,
  patient_name_raw text,
  doctor_name text,
  clinic_name text,
  location text,
  condition_tags text[],
  test_tags text[],
  medicine_tags jsonb,
  readability text,
  note text,
  files jsonb,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tokens text[] := '{}';
  v_token text;
  v_tsquery_parts text[] := '{}';
  v_tsquery tsquery := null;
  v_stopwords text[] := array['of', 'for', 'the', 'in', 'by', 'on', 'to', 'and', 'at', 'with', 'from', 'a', 'an'];
begin
  if q is not null and length(trim(q)) > 0 then
    select coalesce(array_agg(tok), '{}')
    into v_tokens
    from (
      select lower(m[1]) as tok
      from regexp_matches(trim(q), '[[:alnum:]]+', 'g') as m
    ) raw_toks
    where tok <> '' and not (tok = any(v_stopwords));

    if cardinality(v_tokens) = 0 then
      select coalesce(array_agg(lower(m[1])), '{}')
      into v_tokens
      from regexp_matches(trim(q), '[[:alnum:]]+', 'g') as m;
    end if;

    if cardinality(v_tokens) > 0 then
      foreach v_token in array v_tokens loop
        v_tsquery_parts := array_append(v_tsquery_parts, v_token || ':*');
      end loop;
      v_tsquery := to_tsquery('simple', array_to_string(v_tsquery_parts, ' & '));
    end if;
  end if;

  return query
  select
    d.id,
    d.member_id,
    m.full_name as member_name,
    m.aliases as member_aliases,
    d.doc_type,
    d.doc_date,
    d.patient_name_raw,
    d.doctor_name,
    d.clinic_name,
    d.location,
    d.condition_tags,
    d.test_tags,
    d.medicine_tags,
    d.readability,
    d.note,
    d.files,
    d.created_at,
    d.updated_at
  from public.documents d
  join public.members m on m.id = d.member_id
  where
    d.deleted_at is null
    and (p_member_id is null or d.member_id = p_member_id)
    and (p_doc_type is null or d.doc_type = p_doc_type)
    and (
      p_condition is null
      or exists (
        select 1 from unnest(d.condition_tags) ct
        where lower(ct) = lower(p_condition)
      )
    )
    and (
      p_test is null
      or exists (
        select 1 from unnest(d.test_tags) tt
        where lower(tt) = lower(p_test)
      )
    )
    and (p_date_from is null or d.doc_date >= p_date_from)
    and (p_date_to is null or d.doc_date <= p_date_to)
    and (
      cardinality(v_tokens) = 0
      or (v_tsquery is not null and d.search_tsv @@ v_tsquery)
      or not exists (
        select 1 from unnest(v_tokens) tk
        where d.search_text not ilike '%' || tk || '%'
      )
    )
  order by d.doc_date desc nulls last, d.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

revoke all on function public.search_documents(text, uuid, text, text, text, date, date, int, int) from public, anon;
grant execute on function public.search_documents(text, uuid, text, text, text, date, date, int, int) to authenticated;

create or replace function public.search_documents_v2(
  p_query_groups text[] default null,
  p_member_id uuid default null,
  p_doc_type text default null,
  p_condition text default null,
  p_test text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  member_id uuid,
  member_name text,
  member_aliases text[],
  doc_type text,
  doc_date date,
  patient_name_raw text,
  doctor_name text,
  clinic_name text,
  location text,
  condition_tags text[],
  test_tags text[],
  medicine_tags jsonb,
  readability text,
  note text,
  files jsonb,
  lab_values jsonb,
  follow_up_date date,
  ai_summary text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select
    d.id,
    d.member_id,
    m.full_name as member_name,
    m.aliases as member_aliases,
    d.doc_type,
    d.doc_date,
    d.patient_name_raw,
    d.doctor_name,
    d.clinic_name,
    d.location,
    d.condition_tags,
    d.test_tags,
    d.medicine_tags,
    d.readability,
    d.note,
    d.files,
    d.lab_values,
    d.follow_up_date,
    d.ai_summary,
    d.created_at,
    d.updated_at
  from public.documents d
  join public.members m on m.id = d.member_id
  where
    d.deleted_at is null
    and (p_member_id is null or d.member_id = p_member_id)
    and (p_doc_type is null or d.doc_type = p_doc_type)
    and (
      p_condition is null
      or exists (
        select 1 from unnest(d.condition_tags) ct
        where lower(ct) = lower(p_condition)
      )
    )
    and (
      p_test is null
      or exists (
        select 1 from unnest(d.test_tags) tt
        where lower(tt) = lower(p_test)
      )
    )
    and (p_date_from is null or d.doc_date >= p_date_from)
    and (p_date_to is null or d.doc_date <= p_date_to)
    and (
      p_query_groups is null
      or cardinality(p_query_groups) = 0
      or not exists (
        select 1
        from unnest(p_query_groups) grp
        where length(trim(grp)) > 0
          and not exists (
            select 1
            from unnest(string_to_array(lower(grp), '|')) alt
            where length(trim(alt)) > 0
              and d.search_text ilike '%' || trim(alt) || '%'
          )
      )
    )
  order by d.doc_date desc nulls last, d.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

revoke all on function public.search_documents_v2(text[], uuid, text, text, text, date, date, int, int) from public, anon;
grant execute on function public.search_documents_v2(text[], uuid, text, text, text, date, date, int, int) to authenticated;

create or replace function public.search_medicines(
  q text default null,
  p_member_id uuid default null,
  p_active boolean default null
)
returns setof public.medicines
language sql
stable
security invoker
set search_path = ''
as $$
  select med.*
  from public.medicines med
  join public.members m on m.id = med.member_id
  where
    med.deleted_at is null
    and (p_member_id is null or med.member_id = p_member_id)
    and (p_active is null or med.active = p_active)
    and (
      q is null
      or length(trim(q)) = 0
      or concat_ws(
        ' ',
        med.brand_name,
        med.generic_salt,
        med.strength,
        med.form,
        med.condition_tag,
        med.notes,
        m.full_name,
        array_to_string(m.aliases, ' ')
      ) ilike '%' || trim(q) || '%'
    )
  order by med.active desc, med.updated_at desc
  limit 100;
$$;

revoke all on function public.search_medicines(text, uuid, boolean) from public, anon;
grant execute on function public.search_medicines(text, uuid, boolean) to authenticated;
