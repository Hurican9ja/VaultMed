-- VaultMed Fix — Ensure Create Private Space & Sharing work reliably for Admins
-- and approved members (reads authoritative email from auth.users with JWT fallback).
-- Safe & idempotent: run in Supabase SQL Editor.

create or replace function private.current_user_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(
    coalesce(
      (select u.email from auth.users u where u.id = (select auth.uid()) limit 1),
      (select auth.jwt()) ->> 'email',
      ''
    )
  );
$$;

revoke all on function private.current_user_email() from public, anon;
grant execute on function private.current_user_email() to authenticated;

-- Also guarantee every admin has can_create_space = true
update public.allowed_emails
set can_create_space = true
where role = 'admin';

-- Atomic RPC to create a private space and share it with selected family accounts
-- in one transaction (eliminates RLS race between spaces insert + space_members upsert)
create or replace function public.create_private_space(
  p_name text,
  p_shared_emails text[] default '{}'
)
returns public.spaces
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_user_email());
  v_clean_name text := trim(coalesce(p_name, ''));
  v_space public.spaces;
  v_target text;
begin
  if not (select private.can_create_space()) then
    raise exception 'Your account does not have permission to create a private space yet.'
      using errcode = '42501';
  end if;

  if length(v_clean_name) < 1 or length(v_clean_name) > 80 then
    raise exception 'Space name must be between 1 and 80 characters.'
      using errcode = '22023';
  end if;

  insert into public.spaces (name, owner_id, owner_email, is_default)
  values (v_clean_name, v_uid, v_email, false)
  returning * into v_space;

  if p_shared_emails is not null then
    foreach v_target in array p_shared_emails loop
      v_target := lower(trim(coalesce(v_target, '')));
      if v_target <> '' and v_target <> v_email then
        insert into public.space_members (space_id, email, role, added_by)
        values (v_space.id, v_target, 'viewer', v_uid)
        on conflict (space_id, email) do nothing;
      end if;
    end loop;
  end if;

  return v_space;
end;
$$;

revoke all on function public.create_private_space(text, text[]) from public, anon;
grant execute on function public.create_private_space(text, text[]) to authenticated;

-- Also update the direct insert policy so both RPC and direct insert always succeed cleanly
drop policy if exists spaces_insert_authorized on public.spaces;
create policy spaces_insert_authorized
  on public.spaces for insert to authenticated
  with check (
    (select private.can_create_space())
    and is_default = false
    and (owner_id = (select auth.uid()))
    and lower(owner_email) = (select private.current_user_email())
  );
