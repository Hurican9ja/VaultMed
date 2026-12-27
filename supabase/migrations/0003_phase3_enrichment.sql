-- VaultMed Phase 3 — Structured Lab Values, Follow-ups, Duplicate Hashes & Unified Search
-- Run this in Supabase SQL Editor AFTER 0001_phase1_init.sql and 0002_phase2_medicines.sql.
-- Safe & idempotent: can be re-run without breaking existing data.

-- 1. Optional enrichment columns on documents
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

-- 2. Accurate medicine strip photo size tracking
alter table public.medicines
  add column if not exists strip_photo_size_bytes bigint;

-- 3. Update search_text builder to index ai_summary & lab_values test names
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
  p_note text,
  p_ai_summary text default null,
  p_lab_values jsonb default '[]'::jsonb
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
      (
        select string_agg(elem ->> 'test', ' ')
        from jsonb_array_elements(coalesce(p_lab_values, '[]'::jsonb)) elem
        where jsonb_typeof(elem) = 'object' and elem ? 'test'
      ),
      p_ai_summary,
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
    new.note,
    new.ai_summary,
    new.lab_values
  );
  return new;
end;
$$;

-- Also update members rename trigger to pass ai_summary & lab_values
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
      d.note,
      d.ai_summary,
      d.lab_values
    )
    where d.member_id = new.id;
  end if;
  return new;
end;
$$;

-- 4. Indexes for duplicate fingerprinting & upcoming follow-ups
create index if not exists idx_documents_file_hashes
  on public.documents using gin (file_hashes);

create index if not exists idx_documents_follow_up
  on public.documents (follow_up_date asc)
  where follow_up_date is not null;

-- 5. Synonym-group aware document search RPC (SECURITY INVOKER — RLS enforced)
-- Each element in p_query_groups is a pipe-delimited OR group, e.g.:
--   array['sugar|diabetes|hba1c|fbs', 'rohan|papa']
-- Every group must match (AND across groups, OR inside each group).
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
              and (
                d.search_text ilike '%' || trim(alt) || '%'
              )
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

-- 6. Search medicines RPC (SECURITY INVOKER — RLS enforced)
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
    (p_member_id is null or med.member_id = p_member_id)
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
