-- VaultMed Phase 14 — Safe 'Only Me' defaults & Stats performance index
-- Additive & idempotent: does NOT alter visibility of any existing records.

-- 1. Safe default privacy: new uploads and new profiles default to 'private' (Only Me)
alter table public.documents
  alter column visibility set default 'private';

alter table public.account_profiles
  alter column default_visibility set default 'private';

-- 2. Keep list_account_directory() aligned with the new default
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
    coalesce(ap.default_visibility, 'private') as default_visibility,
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

-- 3. Composite partial index for fast per-profile lab stats & timeline queries
create index if not exists idx_documents_member_doc_date
  on public.documents (member_id, doc_date desc nulls last)
  where deleted_at is null;
