-- MedVault Phase 1 (MVP) — Database Schema, Search & Security
-- Run this in Supabase SQL Editor (or via Supabase CLI / MCP).

-- 1. Extensions
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- 2. Private schema for privileged security helper functions
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- 3. Family email allowlist
create table if not exists public.allowed_emails (
  email text primary key,
  label text,
  created_at timestamptz not null default now(),
  constraint allowed_emails_lowercase check (email = lower(email))
);

alter table public.allowed_emails enable row level security;
revoke all on table public.allowed_emails from public, anon, authenticated;
grant select on table public.allowed_emails to authenticated;

-- Helper: checks if the current authenticated user is non-anonymous, email-verified,
-- and present in public.allowed_emails. Kept in non-exposed `private` schema.
create or replace function private.is_allowed_user()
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
    );
$$;

revoke all on function private.is_allowed_user() from public, anon;
grant execute on function private.is_allowed_user() to authenticated;

drop policy if exists allowed_emails_select_self on public.allowed_emails;
create policy allowed_emails_select_self
  on public.allowed_emails
  for select
  to authenticated
  using (
    (select private.is_allowed_user())
    and lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

-- 4. Members table
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  aliases text[] not null default '{}',
  conditions text[] not null default '{}',
  notes text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint members_full_name_not_empty check (length(trim(full_name)) > 0)
);

alter table public.members enable row level security;
revoke all on table public.members from public, anon, authenticated;
grant select, insert, update, delete on table public.members to authenticated;

drop policy if exists members_select_allowed on public.members;
create policy members_select_allowed
  on public.members for select to authenticated
  using ((select private.is_allowed_user()));

drop policy if exists members_insert_allowed on public.members;
create policy members_insert_allowed
  on public.members for insert to authenticated
  with check ((select private.is_allowed_user()));

drop policy if exists members_update_allowed on public.members;
create policy members_update_allowed
  on public.members for update to authenticated
  using ((select private.is_allowed_user()))
  with check ((select private.is_allowed_user()));

drop policy if exists members_delete_allowed on public.members;
create policy members_delete_allowed
  on public.members for delete to authenticated
  using ((select private.is_allowed_user()));

-- 5. Documents table
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  doc_type text not null check (doc_type in ('lab', 'prescription', 'discharge', 'scan', 'bill', 'photo', 'other')),
  doc_date date,
  patient_name_raw text,
  doctor_name text,
  clinic_name text,
  location text,
  condition_tags text[] not null default '{}',
  test_tags text[] not null default '{}',
  -- Array of { name: string, source: "printed" | "handwritten" } (names only, no dosage)
  medicine_tags jsonb not null default '[]'::jsonb check (jsonb_typeof(medicine_tags) = 'array'),
  readability text not null default 'full' check (readability in ('full', 'partial_handwriting', 'metadata_only')),
  note text,
  -- Array of { path, mime_type, original_name, size_bytes, page_order, width?, height? }
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  search_text text not null default '',
  search_tsv tsvector generated always as (to_tsvector('simple', coalesce(search_text, ''))) stored,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.documents enable row level security;
revoke all on table public.documents from public, anon, authenticated;
grant select, insert, update, delete on table public.documents to authenticated;

drop policy if exists documents_select_allowed on public.documents;
create policy documents_select_allowed
  on public.documents for select to authenticated
  using ((select private.is_allowed_user()));

drop policy if exists documents_insert_allowed on public.documents;
create policy documents_insert_allowed
  on public.documents for insert to authenticated
  with check ((select private.is_allowed_user()));

drop policy if exists documents_update_allowed on public.documents;
create policy documents_update_allowed
  on public.documents for update to authenticated
  using ((select private.is_allowed_user()))
  with check ((select private.is_allowed_user()));

drop policy if exists documents_delete_allowed on public.documents;
create policy documents_delete_allowed
  on public.documents for delete to authenticated
  using ((select private.is_allowed_user()));

-- 6. Deterministic search_text builders & updated_at triggers
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.build_document_search_text(
  p_member_id uuid,
  p_doc_type text,
  p_doc_date date,
  p_patient_name_raw text,
  p_doctor_name text,
  p_clinic_name text,
  p_location text,
  p_condition_tags text[],
  p_test_tags text[],
  p_medicine_tags jsonb,
  p_note text
)
returns text
language sql
stable
set search_path = ''
as $$
  select trim(
    concat_ws(
      ' ',
      (select m.full_name from public.members m where m.id = p_member_id),
      (select array_to_string(m.aliases, ' ') from public.members m where m.id = p_member_id),
      p_doc_type,
      case when p_doc_date is not null then to_char(p_doc_date, 'YYYY-MM-DD DD Mon YYYY') else null end,
      p_patient_name_raw,
      p_doctor_name,
      p_clinic_name,
      p_location,
      array_to_string(coalesce(p_condition_tags, '{}'), ' '),
      array_to_string(coalesce(p_test_tags, '{}'), ' '),
      (
        select string_agg(elem ->> 'name', ' ')
        from jsonb_array_elements(coalesce(p_medicine_tags, '[]'::jsonb)) elem
        where jsonb_typeof(elem) = 'object' and elem ? 'name'
      ),
      p_note
    )
  );
$$;

create or replace function private.documents_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.search_text := private.build_document_search_text(
    new.member_id,
    new.doc_type,
    new.doc_date,
    new.patient_name_raw,
    new.doctor_name,
    new.clinic_name,
    new.location,
    new.condition_tags,
    new.test_tags,
    new.medicine_tags,
    new.note
  );
  return new;
end;
$$;

create or replace function private.members_after_update_search()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.full_name is distinct from old.full_name
     or new.aliases is distinct from old.aliases then
    update public.documents d
    set search_text = private.build_document_search_text(
      d.member_id,
      d.doc_type,
      d.doc_date,
      d.patient_name_raw,
      d.doctor_name,
      d.clinic_name,
      d.location,
      d.condition_tags,
      d.test_tags,
      d.medicine_tags,
      d.note
    )
    where d.member_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_members_updated_at on public.members;
create trigger trg_members_updated_at
  before update on public.members
  for each row execute function private.set_updated_at();

drop trigger if exists trg_members_refresh_doc_search on public.members;
create trigger trg_members_refresh_doc_search
  after update on public.members
  for each row execute function private.members_after_update_search();

drop trigger if exists trg_documents_before_write on public.documents;
create trigger trg_documents_before_write
  before insert or update on public.documents
  for each row execute function private.documents_before_write();

-- 7. Indexes for instant deterministic search & timeline filters
create index if not exists idx_documents_search_tsv on public.documents using gin (search_tsv);
create index if not exists idx_documents_search_trgm on public.documents using gin (search_text gin_trgm_ops);
create index if not exists idx_documents_condition_tags on public.documents using gin (condition_tags);
create index if not exists idx_documents_test_tags on public.documents using gin (test_tags);
create index if not exists idx_documents_member_date on public.documents (member_id, doc_date desc nulls last, created_at desc);
create index if not exists idx_documents_date on public.documents (doc_date desc nulls last, created_at desc);

-- 8. Deterministic search RPC (SECURITY INVOKER — RLS enforced automatically)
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

    -- Fallback: if user typed only stopwords, keep raw alnum tokens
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
    (p_member_id is null or d.member_id = p_member_id)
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

-- 9. Private Storage bucket: medical-docs (never public)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'medical-docs',
  'medical-docs',
  false,
  15728640, -- 15 MB per file
  array['application/pdf', 'image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = array['application/pdf', 'image/webp', 'image/jpeg', 'image/png'];

drop policy if exists medical_docs_select_allowed on storage.objects;
create policy medical_docs_select_allowed
  on storage.objects for select to authenticated
  using (bucket_id = 'medical-docs' and (select private.is_allowed_user()));

drop policy if exists medical_docs_insert_allowed on storage.objects;
create policy medical_docs_insert_allowed
  on storage.objects for insert to authenticated
  with check (bucket_id = 'medical-docs' and (select private.is_allowed_user()));

drop policy if exists medical_docs_update_allowed on storage.objects;
create policy medical_docs_update_allowed
  on storage.objects for update to authenticated
  using (bucket_id = 'medical-docs' and (select private.is_allowed_user()))
  with check (bucket_id = 'medical-docs' and (select private.is_allowed_user()));

drop policy if exists medical_docs_delete_allowed on storage.objects;
create policy medical_docs_delete_allowed
  on storage.objects for delete to authenticated
  using (bucket_id = 'medical-docs' and (select private.is_allowed_user()));

-- 10. Lightweight health-check hint for optional keep-alive ping
-- Never expose sensitive tables to anon; create no anon policies.
-- After running this migration, insert your family emails:
--   insert into public.allowed_emails (email, label) values ('you@gmail.com', 'Admin');
