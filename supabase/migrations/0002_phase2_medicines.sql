-- MedVault Phase 2 — Active & Past Medicines (Strip Scanner)
-- Run this in Supabase SQL Editor AFTER 0001_phase1_init.sql.

create table if not exists public.medicines (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  brand_name text not null,
  generic_salt text,
  strength text,
  form text not null default 'tablet'
    check (form in ('tablet', 'capsule', 'eye_drop', 'injection', 'syrup', 'other')),
  condition_tag text,
  -- User-tapped pills only; never AI-guessed
  timing text[] not null default '{}',
  food_note text not null default 'none'
    check (food_note in ('before_food', 'after_food', 'any', 'none')),
  active boolean not null default true,
  strip_photo_path text,
  source_doc_id uuid references public.documents(id) on delete set null,
  notes text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint medicines_brand_name_not_empty check (length(trim(brand_name)) > 0),
  constraint medicines_timing_valid check (timing <@ array['morning', 'afternoon', 'night']::text[])
);

alter table public.medicines enable row level security;
revoke all on table public.medicines from public, anon, authenticated;
grant select, insert, update, delete on table public.medicines to authenticated;

drop policy if exists medicines_select_allowed on public.medicines;
create policy medicines_select_allowed
  on public.medicines for select to authenticated
  using ((select private.is_allowed_user()));

drop policy if exists medicines_insert_allowed on public.medicines;
create policy medicines_insert_allowed
  on public.medicines for insert to authenticated
  with check ((select private.is_allowed_user()));

drop policy if exists medicines_update_allowed on public.medicines;
create policy medicines_update_allowed
  on public.medicines for update to authenticated
  using ((select private.is_allowed_user()))
  with check ((select private.is_allowed_user()));

drop policy if exists medicines_delete_allowed on public.medicines;
create policy medicines_delete_allowed
  on public.medicines for delete to authenticated
  using ((select private.is_allowed_user()));

drop trigger if exists trg_medicines_updated_at on public.medicines;
create trigger trg_medicines_updated_at
  before update on public.medicines
  for each row execute function private.set_updated_at();

create index if not exists idx_medicines_member_active
  on public.medicines (member_id, active, updated_at desc);

create index if not exists idx_medicines_source_doc
  on public.medicines (source_doc_id)
  where source_doc_id is not null;
