import type { Session } from '@supabase/supabase-js';

/**
 * Matches @supabase/supabase-js v2 default auth storageKey formula:
 * `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
 */
export function deriveSupabaseAuthStorageKey(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;
  try {
    const host = new URL(supabaseUrl).hostname;
    const projectRef = host.split('.')[0]?.trim();
    if (!projectRef) return null;
    return `sb-${projectRef}-auth-token`;
  } catch {
    return null;
  }
}

/**
 * Detects an active Supabase OAuth / magic-link callback in the URL so we wait
 * for Supabase to finish exchanging tokens before rendering the UI.
 */
export function isAuthCallbackUrl(search: string, hash: string): boolean {
  try {
    const params = new URLSearchParams(search);
    if (params.has('code') || params.has('token_hash') || params.has('error')) {
      return true;
    }
  } catch {
    // ignore malformed query strings
  }
  const h = hash || '';
  return (
    h.includes('access_token=') ||
    h.includes('refresh_token=') ||
    h.includes('error=') ||
    h.includes('type=magiclink') ||
    h.includes('type=recovery')
  );
}

/**
 * Safely parses a locally stored Supabase session JSON entry for instant
 * optimistic boot on returning verified devices.
 */
export function parseStoredSupabaseSession(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    const candidate =
      record.currentSession && typeof record.currentSession === 'object'
        ? (record.currentSession as Record<string, unknown>)
        : record;

    const accessToken = candidate.access_token;
    const refreshToken = candidate.refresh_token;
    const user = candidate.user;

    if (typeof accessToken !== 'string' || accessToken.length === 0) return null;
    if (typeof refreshToken !== 'string' || refreshToken.length === 0) return null;
    if (!user || typeof user !== 'object') return null;

    const userRec = user as Record<string, unknown>;
    if (typeof userRec.id !== 'string' || userRec.id.length === 0) return null;
    if (typeof userRec.email !== 'string' || userRec.email.length === 0) return null;

    return candidate as unknown as Session;
  } catch {
    return null;
  }
}

/**
 * Distinguishes offline / transient fetch failures (keep optimistic offline
 * mode intact) from real auth rejections such as revoked tokens (sign out).
 */
export function isRetryableAuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: unknown; status?: unknown; message?: unknown };
  if (rec.name === 'AuthRetryableFetchError') return true;
  if (rec.status === 0) return true;
  if (typeof rec.message === 'string') {
    const msg = rec.message.toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('load failed') ||
      msg.includes('network request failed') ||
      msg.includes('fetch')
    );
  }
  return false;
}

/**
 * Distinguishes explicit / permanent Supabase Auth rejections (where we must
 * sign the user out) from transient timeouts, tab-wake races, or offline errors
 * (where we keep returning verified users signed in).
 */
export function isPermanentAuthRejection(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { status?: unknown; code?: unknown; message?: unknown };
  const code = String(rec.code ?? '').toLowerCase();
  const msg = String(rec.message ?? '').toLowerCase();
  const status = typeof rec.status === 'number' ? rec.status : 0;

  if (
    code === 'refresh_token_not_found' ||
    code === 'session_not_found' ||
    code === 'session_expired' ||
    code === 'user_banned' ||
    code === 'user_not_found' ||
    code === 'invalid_grant'
  ) {
    return true;
  }

  if (
    msg.includes('invalid refresh token') ||
    msg.includes('refresh token not found') ||
    msg.includes('refresh token already used') ||
    msg.includes('session_not_found') ||
    msg.includes('session expired') ||
    msg.includes('invalid_grant') ||
    msg.includes('user is banned')
  ) {
    return true;
  }

  return status === 401 || status === 403;
}
