export const GEMINI_FREE_DAILY_LIMIT = 500;
export const AI_USAGE_CHANGE_EVENT = 'vaultmed-ai-usage-change';

const AI_USAGE_STORAGE_KEY = 'vaultmed_ai_usage_v1';

export interface AiUsageSnapshot {
  date: string;
  usedToday: number;
  dailyLimit: number;
  remainingEstimate: number;
  totalAllTime: number;
  hitRateLimitToday: boolean;
}

function getLocalDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function emitUsageChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AI_USAGE_CHANGE_EVENT));
  }
}

interface StoredUsage {
  date?: string;
  usedToday?: number;
  totalAllTime?: number;
  hitRateLimitToday?: boolean;
}

function readStoredUsage(today: string): StoredUsage {
  try {
    const raw = localStorage.getItem(AI_USAGE_STORAGE_KEY);
    if (!raw) return { date: today, usedToday: 0, totalAllTime: 0, hitRateLimitToday: false };
    const parsed = JSON.parse(raw) as StoredUsage;
    const totalAllTime =
      typeof parsed.totalAllTime === 'number' && Number.isFinite(parsed.totalAllTime)
        ? Math.max(0, Math.floor(parsed.totalAllTime))
        : 0;
    if (parsed.date !== today) {
      return { date: today, usedToday: 0, totalAllTime, hitRateLimitToday: false };
    }
    const usedToday =
      typeof parsed.usedToday === 'number' && Number.isFinite(parsed.usedToday)
        ? Math.max(0, Math.floor(parsed.usedToday))
        : 0;
    return {
      date: today,
      usedToday,
      totalAllTime,
      hitRateLimitToday: Boolean(parsed.hitRateLimitToday),
    };
  } catch {
    return { date: today, usedToday: 0, totalAllTime: 0, hitRateLimitToday: false };
  }
}

export function getAiUsageSnapshot(
  dailyLimit = GEMINI_FREE_DAILY_LIMIT,
  now = new Date(),
): AiUsageSnapshot {
  const today = getLocalDateKey(now);
  const stored = readStoredUsage(today);
  const usedToday = stored.usedToday ?? 0;
  return {
    date: today,
    usedToday,
    dailyLimit,
    remainingEstimate: Math.max(0, dailyLimit - usedToday),
    totalAllTime: stored.totalAllTime ?? 0,
    hitRateLimitToday: Boolean(stored.hitRateLimitToday),
  };
}

export function recordAiCall(): void {
  const today = getLocalDateKey();
  const stored = readStoredUsage(today);
  try {
    localStorage.setItem(
      AI_USAGE_STORAGE_KEY,
      JSON.stringify({
        date: today,
        usedToday: (stored.usedToday ?? 0) + 1,
        totalAllTime: (stored.totalAllTime ?? 0) + 1,
        hitRateLimitToday: Boolean(stored.hitRateLimitToday),
      }),
    );
  } catch {
    // ignore storage errors
  }
  emitUsageChange();
}

export function recordAiRateLimitHit(): void {
  const today = getLocalDateKey();
  const stored = readStoredUsage(today);
  try {
    localStorage.setItem(
      AI_USAGE_STORAGE_KEY,
      JSON.stringify({
        date: today,
        usedToday: stored.usedToday ?? 0,
        totalAllTime: stored.totalAllTime ?? 0,
        hitRateLimitToday: true,
      }),
    );
  } catch {
    // ignore storage errors
  }
  emitUsageChange();
}
