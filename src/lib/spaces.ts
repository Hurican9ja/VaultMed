import { supabase } from './supabase';
import type { FamilyDirectoryEntry, SpaceMemberRecord, SpaceRecord } from './types';

export function isMissingSpacesError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();

  // Never treat RLS / policy / constraint errors as "migration missing"
  if (
    code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('violates check constraint') ||
    msg.includes('duplicate key')
  ) {
    return false;
  }

  if (code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205') {
    return true;
  }

  return (
    (msg.includes('does not exist') || msg.includes('could not find')) &&
    (msg.includes('spaces') ||
      msg.includes('space_id') ||
      msg.includes('can_create_space') ||
      msg.includes('shared_with_emails'))
  );
}

export async function fetchAccessibleSpaces(): Promise<{
  spaces: SpaceRecord[];
  supported: boolean;
}> {
  const { data, error } = await supabase
    .from('spaces')
    .select('*')
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingSpacesError(error)) {
      return { spaces: [], supported: false };
    }
    throw error;
  }

  return { spaces: (data ?? []) as SpaceRecord[], supported: true };
}

export async function createPrivateSpace(params: {
  name: string;
  ownerId: string;
  ownerEmail: string;
  sharedEmails?: string[];
}): Promise<SpaceRecord> {
  const cleanName = params.name.trim().slice(0, 80);
  if (!cleanName) throw new Error('Enter a name for your space.');
  const cleanShared = Array.from(
    new Set((params.sharedEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean)),
  );

  // Prefer atomic SECURITY DEFINER RPC (0009) so spaces + initial sharing happen in one transaction
  const rpcRes = await supabase.rpc('create_private_space', {
    p_name: cleanName,
    p_shared_emails: cleanShared,
  });
  if (!rpcRes.error && rpcRes.data) {
    return rpcRes.data as SpaceRecord;
  }

  const rpcCode = String(rpcRes.error?.code ?? '');
  const rpcMsg = String(rpcRes.error?.message ?? '').toLowerCase();
  const rpcMissing =
    rpcCode === 'PGRST202' || rpcCode === '42883' || rpcMsg.includes('could not find the function');
  if (rpcRes.error && !rpcMissing) {
    throw rpcRes.error;
  }

  // Fallback before migration 0009 is run
  const { data, error } = await supabase
    .from('spaces')
    .insert({
      name: cleanName,
      owner_id: params.ownerId,
      owner_email: params.ownerEmail.trim().toLowerCase(),
      is_default: false,
    })
    .select('*')
    .single();

  if (error) {
    if (isMissingSpacesError(error)) {
      throw new Error(
        'Run supabase/migrations/0007_private_spaces.sql in Supabase SQL Editor to turn on private spaces.',
      );
    }
    throw error;
  }
  const created = data as SpaceRecord;
  if (cleanShared.length > 0) {
    await Promise.all(
      cleanShared.map((email) =>
        addSpaceMember({
          spaceId: created.id,
          email,
          role: 'viewer',
          addedBy: params.ownerId,
        }),
      ),
    );
  }
  return created;
}

export async function renameSpace(spaceId: string, name: string): Promise<void> {
  const cleanName = name.trim().slice(0, 80);
  if (!cleanName) throw new Error('Enter a space name.');
  const { error } = await supabase.from('spaces').update({ name: cleanName }).eq('id', spaceId);
  if (error) throw error;
}

export async function deleteSpace(spaceId: string): Promise<void> {
  const { error } = await supabase.from('spaces').delete().eq('id', spaceId);
  if (error) throw error;
}

export async function fetchSpaceMembers(spaceId: string): Promise<SpaceMemberRecord[]> {
  const { data, error } = await supabase
    .from('space_members')
    .select('*')
    .eq('space_id', spaceId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as SpaceMemberRecord[];
}

export async function addSpaceMember(params: {
  spaceId: string;
  email: string;
  role: 'editor' | 'viewer';
  addedBy: string;
}): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  const { error } = await supabase.from('space_members').upsert(
    {
      space_id: params.spaceId,
      email: cleanEmail,
      role: params.role,
      added_by: params.addedBy,
    },
    { onConflict: 'space_id,email' },
  );
  if (error) throw error;
}

export async function removeSpaceMember(spaceId: string, email: string): Promise<void> {
  const { error } = await supabase
    .from('space_members')
    .delete()
    .eq('space_id', spaceId)
    .eq('email', email.trim().toLowerCase());
  if (error) throw error;
}

export async function fetchFamilyDirectory(): Promise<FamilyDirectoryEntry[]> {
  const { data, error } = await supabase.rpc('list_family_directory');
  if (error) return [];
  return (data ?? []) as FamilyDirectoryEntry[];
}

export async function setAccountCanCreateSpace(
  email: string,
  canCreateSpace: boolean,
): Promise<void> {
  const { error } = await supabase
    .from('allowed_emails')
    .update({ can_create_space: canCreateSpace })
    .eq('email', email.trim().toLowerCase());
  if (error) throw error;
}

export async function updateDocumentSharing(
  docId: string,
  sharedWithEmails: string[] | null,
): Promise<void> {
  const normalized =
    sharedWithEmails === null
      ? null
      : Array.from(new Set(sharedWithEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  const { error } = await supabase
    .from('documents')
    .update({ shared_with_emails: normalized })
    .eq('id', docId);
  if (error) throw error;
}

/**
 * Updates the signed-in account holder's own display name in both Supabase Auth
 * user_metadata and public.allowed_emails.label (via safe RPC when 0008 is applied).
 */
export async function updateMyDisplayName(name: string): Promise<string> {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error('Please enter your name.');

  const { error: authErr } = await supabase.auth.updateUser({
    data: { full_name: clean },
  });
  if (authErr) throw authErr;

  const { error: rpcErr } = await supabase.rpc('update_my_display_name', { p_name: clean });
  if (rpcErr) {
    const code = String(rpcErr.code ?? '');
    const msg = String(rpcErr.message ?? '').toLowerCase();
    // Gracefully skip DB label sync only if migration 0008 has not been run yet
    if (code !== 'PGRST202' && code !== '42883' && !msg.includes('could not find the function')) {
      throw rpcErr;
    }
  }
  return clean;
}
