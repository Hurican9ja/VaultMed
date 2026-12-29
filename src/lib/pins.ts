export const PIN_CHANGE_EVENT = 'vaultmed-pins-change';

const PINS_STORAGE_PREFIX = 'vaultmed_home_pins_v1:';

export interface HomePins {
  memberIds: string[];
  docIds: string[];
}

const EMPTY_PINS: HomePins = { memberIds: [], docIds: [] };

function storageKey(userId: string): string {
  return `${PINS_STORAGE_PREFIX}${userId}`;
}

function triggerHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
  } catch {
    // ignore unsupported vibration API
  }
}

function emitPinChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PIN_CHANGE_EVENT));
  }
}

export function sanitizeHomePins(input: unknown): HomePins {
  if (!input || typeof input !== 'object') return { memberIds: [], docIds: [] };
  const rec = input as { memberIds?: unknown; docIds?: unknown };
  const cleanList = (val: unknown): string[] => {
    if (!Array.isArray(val)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of val) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          out.push(trimmed);
        }
      }
    }
    return out;
  };
  return {
    memberIds: cleanList(rec.memberIds),
    docIds: cleanList(rec.docIds),
  };
}

export function getHomePins(userId: string | null | undefined): HomePins {
  if (!userId || typeof localStorage === 'undefined') return EMPTY_PINS;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return EMPTY_PINS;
    return sanitizeHomePins(JSON.parse(raw));
  } catch {
    return EMPTY_PINS;
  }
}

function saveHomePins(userId: string, pins: HomePins): HomePins {
  const clean = sanitizeHomePins(pins);
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  triggerHaptic();
  emitPinChange();
  return clean;
}

export function togglePinnedMember(
  userId: string | null | undefined,
  memberId: string,
): { pins: HomePins; pinned: boolean } {
  if (!userId) return { pins: EMPTY_PINS, pinned: false };
  const current = getHomePins(userId);
  const exists = current.memberIds.includes(memberId);
  const nextMemberIds = exists
    ? current.memberIds.filter((id) => id !== memberId)
    : [memberId, ...current.memberIds];
  return {
    pins: saveHomePins(userId, { ...current, memberIds: nextMemberIds }),
    pinned: !exists,
  };
}

export function togglePinnedDoc(
  userId: string | null | undefined,
  docId: string,
): { pins: HomePins; pinned: boolean } {
  if (!userId) return { pins: EMPTY_PINS, pinned: false };
  const current = getHomePins(userId);
  const exists = current.docIds.includes(docId);
  const nextDocIds = exists
    ? current.docIds.filter((id) => id !== docId)
    : [docId, ...current.docIds];
  return {
    pins: saveHomePins(userId, { ...current, docIds: nextDocIds }),
    pinned: !exists,
  };
}

export function isMemberPinnedOnHome(
  pins: HomePins,
  memberId: string,
): boolean {
  return pins.memberIds.includes(memberId);
}

export function isDocPinnedOnHome(
  pins: HomePins,
  docId: string,
): boolean {
  return pins.docIds.includes(docId);
}
