-- VaultMed Phase 9 — Self-Service Account Display Names
-- Run in Supabase SQL Editor AFTER 0007_private_spaces.sql.
-- Safe & idempotent: lets any allowed family member set their OWN display name
-- so sharing pickers and the Members list show friendly names instead of raw emails.

create or replace function public.update_my_display_name(p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := trim(coalesce(p_name, ''));
  v_email text := (select private.current_user_email());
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

  return v_clean;
end;
$$;

revoke all on function public.update_my_display_name(text) from public, anon;
grant execute on function public.update_my_display_name(text) to authenticated;

-- Also ensure existing admins can always insert/manage spaces cleanly
grant execute on function private.can_create_space() to authenticated;
grant execute on function private.is_space_owner(uuid) to authenticated;
grant execute on function private.current_user_email() to authenticated;
