/**
 * Deterministic per-member avatar tone & initials helpers so every family member
 * looks consistently identifiable across Sidebar, Filter Strip, Cards, and Profile pages.
 * Helps prevent mixing up one family member's medical records with another's.
 */

export const MEMBER_AVATAR_TONES = [
  'bg-teal-50 text-teal-800 border-teal-200',
  'bg-emerald-50 text-emerald-800 border-emerald-200',
  'bg-sky-50 text-sky-800 border-sky-200',
  'bg-amber-50 text-amber-900 border-amber-200',
  'bg-rose-50 text-rose-800 border-rose-200',
] as const;

export function getMemberAvatarTone(memberId: string | null | undefined): string {
  if (!memberId) return MEMBER_AVATAR_TONES[0]!;
  let hash = 0;
  for (let i = 0; i < memberId.length; i += 1) {
    hash = (hash * 31 + memberId.charCodeAt(i)) >>> 0;
  }
  return MEMBER_AVATAR_TONES[hash % MEMBER_AVATAR_TONES.length]!;
}

export function getMemberInitials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}
