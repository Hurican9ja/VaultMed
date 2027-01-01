import { STORAGE_BUCKET } from './constants';
import { getSignedFileUrl } from './storage';
import { supabase } from './supabase';
import type { DocVisibility, DocumentRecord } from './types';

export interface AccountProfile {
  user_id: string | null;
  email: string;
  display_name: string;
  bio: string | null;
  avatar_path: string | null;
  avatar_url: string | null;
  show_uploads_on_profile: boolean;
  default_visibility?: DocVisibility;
  personal_space_id?: string | null;
  role: 'admin' | 'member';
  can_create_space: boolean;
}

const avatarUrlCache = new Map<string, { url: string; expiresAt: number }>();

export function getProfileDisplayName(
  profile: Pick<AccountProfile, 'display_name' | 'email'>,
): string {
  const clean = (profile.display_name ?? '').trim();
  if (clean && clean.toLowerCase() !== 'family') return clean;
  return profile.email;
}

export function matchesProfileSearch(
  profile: Pick<AccountProfile, 'display_name' | 'email' | 'bio'>,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    profile.email.toLowerCase().includes(q) ||
    (profile.display_name ?? '').toLowerCase().includes(q) ||
    (profile.bio ?? '').toLowerCase().includes(q)
  );
}

export function isMissingProfilesError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42883' ||
    msg.includes('account_profiles') ||
    msg.includes('list_account_profiles') ||
    msg.includes('list_profile_documents')
  );
}

export async function fetchAccountProfiles(): Promise<{
  profiles: AccountProfile[];
  supported: boolean;
}> {
  const { data, error } = await supabase.rpc('list_account_profiles');
  if (error) {
    if (isMissingProfilesError(error)) {
      return { profiles: [], supported: false };
    }
    throw error;
  }
  return { profiles: (data ?? []) as AccountProfile[], supported: true };
}

export async function upsertMyAccountProfile(params: {
  userId: string;
  email: string;
  displayName: string;
  bio: string | null;
  avatarPath?: string | null;
  avatarUrl?: string | null;
  showUploadsOnProfile: boolean;
}): Promise<void> {
  const cleanName = params.displayName.trim().slice(0, 80);
  if (!cleanName) throw new Error('Please enter your name.');
  const cleanBio = params.bio?.trim().slice(0, 200) || null;
  const cleanEmail = params.email.trim().toLowerCase();

  // Keep Supabase Auth metadata synced so it works seamlessly everywhere
  const { error: authErr } = await supabase.auth.updateUser({
    data: { full_name: cleanName },
  });
  if (authErr) throw authErr;

  const { error: dbErr } = await supabase.from('account_profiles').upsert(
    {
      user_id: params.userId,
      email: cleanEmail,
      display_name: cleanName,
      bio: cleanBio,
      ...(params.avatarPath !== undefined ? { avatar_path: params.avatarPath } : {}),
      ...(params.avatarUrl !== undefined ? { avatar_url: params.avatarUrl } : {}),
      show_uploads_on_profile: params.showUploadsOnProfile,
    },
    { onConflict: 'user_id' },
  );

  if (dbErr) throw dbErr;

  // Also keep allowed_emails.label synced via 0008 RPC (best-effort)
  void supabase.rpc('update_my_display_name', { p_name: cleanName }).then(() => {});
}

/**
 * Resizes and center-crops an uploaded image to a crisp 256×256 WebP avatar (<30 KB)
 * entirely in the browser before uploading to private Storage.
 */
export async function compressAvatarImage(file: File): Promise<Blob> {
  const size = 256;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process image in this browser.');

  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/webp', 0.85),
  );
  if (blob) return blob;

  const fallback = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85),
  );
  if (!fallback) throw new Error('Could not convert avatar image.');
  return fallback;
}

export async function uploadMyAvatar(userId: string, file: File): Promise<string> {
  const processed = await compressAvatarImage(file);
  const ext = processed.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `avatars/${userId}/avatar.${ext}`;

  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, processed, {
    contentType: processed.type || 'image/webp',
    upsert: true,
  });
  if (error) throw error;

  // Bust cached signed URL so the new photo shows immediately
  avatarUrlCache.delete(path);
  return path;
}

export async function resolveAvatarUrl(
  profile: Pick<AccountProfile, 'avatar_path' | 'avatar_url'>,
): Promise<string | null> {
  if (profile.avatar_path) {
    const cached = avatarUrlCache.get(profile.avatar_path);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
    try {
      const signed = await getSignedFileUrl(profile.avatar_path);
      avatarUrlCache.set(profile.avatar_path, {
        url: signed,
        expiresAt: Date.now() + 45 * 60 * 1000,
      });
      return signed;
    } catch {
      // fall through to Google photo URL
    }
  }
  return profile.avatar_url || null;
}

export async function fetchProfileDocuments(targetUserId: string): Promise<DocumentRecord[]> {
  const { data, error } = await supabase.rpc('list_profile_documents', {
    p_target_user_id: targetUserId,
  });
  if (error) {
    if (isMissingProfilesError(error)) return [];
    throw error;
  }
  return (data ?? []) as DocumentRecord[];
}

/* ---------- Phase 12: Account <-> Health Profile Linking & Duplicate Merge ---------- */

export interface AccountDirectoryEntry extends AccountProfile {
  linked_member_id: string | null;
  linked_member_name: string | null;
}

export async function fetchAccountDirectory(): Promise<{
  entries: AccountDirectoryEntry[];
  linkSupported: boolean;
}> {
  const { data, error } = await supabase.rpc('list_account_directory');
  if (error) {
    const code = String((error as { code?: unknown }).code ?? '');
    const msg = String((error as { message?: unknown }).message ?? '').toLowerCase();
    if (code === '42883' || code === 'PGRST202' || msg.includes('list_account_directory')) {
      const base = await fetchAccountProfiles();
      return {
        entries: base.profiles.map((p) => ({
          ...p,
          linked_member_id: null,
          linked_member_name: null,
        })),
        linkSupported: false,
      };
    }
    throw error;
  }
  return { entries: (data ?? []) as AccountDirectoryEntry[], linkSupported: true };
}

export async function adminLinkAccountToMember(
  email: string,
  memberId: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('admin_link_account_to_member', {
    p_email: email.trim().toLowerCase(),
    p_member_id: memberId,
  });
  if (error) throw error;
}

export async function requestMemberLink(memberId: string): Promise<void> {
  const { error } = await supabase.rpc('request_member_link', {
    p_member_id: memberId,
  });
  if (error) throw error;
}

export async function approveMemberLink(
  memberId: string,
  approve: boolean,
): Promise<void> {
  const { error } = await supabase.rpc('approve_member_link', {
    p_member_id: memberId,
    p_approve: approve,
  });
  if (error) throw error;
}

export async function mergeDuplicateMembers(
  sourceId: string,
  targetId: string,
): Promise<{ docs_moved: number; meds_moved: number }> {
  const { data, error } = await supabase.rpc('merge_duplicate_members', {
    p_source_id: sourceId,
    p_target_id: targetId,
  });
  if (error) throw error;
  const res = (data ?? {}) as { docs_moved?: number; meds_moved?: number };
  return { docs_moved: res.docs_moved ?? 0, meds_moved: res.meds_moved ?? 0 };
}
