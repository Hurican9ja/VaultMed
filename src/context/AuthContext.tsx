import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  isAuthCallbackUrl,
  isPermanentAuthRejection,
  isRetryableAuthError,
  parseStoredSupabaseSession,
} from '../lib/authBoot';
import { clearOfflineCache, setOfflineCacheOwner } from '../lib/offlineCache';
import { isSupabaseConfigured, supabase, supabaseAuthStorageKey } from '../lib/supabase';
import { clearSignedUrlCache } from '../lib/storage';
import type { AllowedEmailRole } from '../lib/types';

type AllowlistStatus = 'idle' | 'checking' | 'allowed' | 'denied' | 'error';

const ALLOWLIST_CACHE_KEY = 'vaultmed_allowlist_ok_v1';

interface CachedAllowlistEntry {
  userId: string;
  email: string;
  role?: AllowedEmailRole;
  canCreateSpace?: boolean;
}

function isMissingRoleError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('role') ||
    msg.includes('can_create_space')
  );
}

function readCachedAllowlist(): CachedAllowlistEntry | null {
  try {
    const raw = localStorage.getItem(ALLOWLIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAllowlistEntry>;
    if (typeof parsed.userId === 'string' && typeof parsed.email === 'string') {
      return {
        userId: parsed.userId,
        email: parsed.email,
        role: parsed.role === 'admin' || parsed.role === 'member' ? parsed.role : undefined,
        canCreateSpace: Boolean(parsed.canCreateSpace),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedAllowlist(
  user: User,
  role?: AllowedEmailRole,
  canCreateSpace = false,
): void {
  try {
    localStorage.setItem(
      ALLOWLIST_CACHE_KEY,
      JSON.stringify({
        userId: user.id,
        email: (user.email ?? '').toLowerCase(),
        role,
        canCreateSpace,
      }),
    );
  } catch {
    // ignore storage errors
  }
}

function clearCachedAllowlist(): void {
  try {
    localStorage.removeItem(ALLOWLIST_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  configured: boolean;
  session: Session | null;
  user: User | null;
  authLoading: boolean;
  allowlistStatus: AllowlistStatus;
  allowlistError: string | null;
  isAdmin: boolean;
  canCreateSpace: boolean;
  adminSchemaReady: boolean;
  signInWithGoogle: () => Promise<void>;
  sendEmailOtp: (email: string) => Promise<void>;
  verifyEmailOtp: (email: string, token: string) => Promise<void>;
  signOut: () => Promise<void>;
  recheckAllowlist: (options?: { silent?: boolean }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface InitialAuthBoot {
  session: Session | null;
  authLoading: boolean;
  allowlistStatus: AllowlistStatus;
  isAdmin: boolean;
  canCreateSpace: boolean;
  verifiedUserId: string | null;
  optimisticBoot: boolean;
}

function readInitialAuthBoot(): InitialAuthBoot {
  if (!isSupabaseConfigured || typeof window === 'undefined') {
    return {
      session: null,
      authLoading: false,
      allowlistStatus: 'idle',
      isAdmin: false,
      canCreateSpace: false,
      verifiedUserId: null,
      optimisticBoot: false,
    };
  }

  const callbackPending = isAuthCallbackUrl(window.location.search, window.location.hash);
  let storedSession: Session | null = null;
  if (!callbackPending && supabaseAuthStorageKey) {
    try {
      storedSession = parseStoredSupabaseSession(localStorage.getItem(supabaseAuthStorageKey));
    } catch {
      storedSession = null;
    }
  }

  const cachedAllowlist = readCachedAllowlist();

  // Case A: Returning verified user — open app shell on frame 1 while refreshing in background
  if (
    !callbackPending &&
    storedSession &&
    cachedAllowlist &&
    cachedAllowlist.userId === storedSession.user.id
  ) {
    return {
      session: storedSession,
      authLoading: false,
      allowlistStatus: 'allowed',
      isAdmin: cachedAllowlist.role === 'admin',
      canCreateSpace: cachedAllowlist.role === 'admin' || Boolean(cachedAllowlist.canCreateSpace),
      verifiedUserId: storedSession.user.id,
      optimisticBoot: true,
    };
  }

  // Case B: Clean logged-out visit — open Login screen immediately with zero spinner flash
  if (!callbackPending && !storedSession) {
    return {
      session: null,
      authLoading: false,
      allowlistStatus: 'idle',
      isAdmin: false,
      canCreateSpace: false,
      verifiedUserId: null,
      optimisticBoot: false,
    };
  }

  // Case C: OAuth callback exchange in progress or stored session without allowlist cache
  return {
    session: null,
    authLoading: true,
    allowlistStatus: 'idle',
    isAdmin: false,
    canCreateSpace: false,
    verifiedUserId: null,
    optimisticBoot: false,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initialBootRef = useRef<InitialAuthBoot | null>(null);
  if (initialBootRef.current === null) {
    initialBootRef.current = readInitialAuthBoot();
  }
  const initialBoot = initialBootRef.current;

  const [session, setSession] = useState<Session | null>(initialBoot.session);
  const [authLoading, setAuthLoading] = useState(initialBoot.authLoading);
  const [allowlistStatus, setAllowlistStatus] = useState<AllowlistStatus>(
    initialBoot.allowlistStatus,
  );
  const [allowlistError, setAllowlistError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(initialBoot.isAdmin);
  const [canCreateSpace, setCanCreateSpace] = useState<boolean>(initialBoot.canCreateSpace);
  const [adminSchemaReady, setAdminSchemaReady] = useState<boolean>(true);
  const verifiedUserIdRef = useRef<string | null>(initialBoot.verifiedUserId);
  const optimisticBootRef = useRef<boolean>(initialBoot.optimisticBoot);

  const checkAllowlist = useCallback(
    async (activeSession: Session | null, options: { silent?: boolean } = {}) => {
      if (!isSupabaseConfigured || !activeSession?.user) {
        verifiedUserIdRef.current = null;
        setAllowlistStatus('idle');
        setAllowlistError(null);
        setIsAdmin(false);
        return;
      }

      const activeUser = activeSession.user;
      const activeEmail = (activeUser.email ?? '').toLowerCase();
      const cached = readCachedAllowlist();
      const isAlreadyVerified =
        verifiedUserIdRef.current === activeUser.id || cached?.userId === activeUser.id;

      // Immediately trust verified cache so minimize/reopen/token-refresh never flashes a loader
      if (isAlreadyVerified) {
        verifiedUserIdRef.current = activeUser.id;
        setAllowlistStatus('allowed');
        setAllowlistError(null);
        if (cached?.userId === activeUser.id && cached.role) {
          setIsAdmin(cached.role === 'admin');
        }
      } else if (!options.silent) {
        setAllowlistStatus('checking');
        setAllowlistError(null);
      }

      // When truly offline with a verified cached session, allow immediate read-only offline mode
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!isAlreadyVerified) {
          setAllowlistStatus('error');
          setAllowlistError('No internet connection. Please connect once to check your access.');
        }
        return;
      }

      try {
        // Attempt Phase 8 query with can_create_space first
        let roleRes = await supabase
          .from('allowed_emails')
          .select('email, role, can_create_space')
          .eq('email', activeEmail)
          .limit(1);

        if (roleRes.error && isMissingRoleError(roleRes.error)) {
          // Fallback before migration 0007 (still has role from 0004)
          roleRes = (await supabase
            .from('allowed_emails')
            .select('email, role')
            .eq('email', activeEmail)
            .limit(1)) as typeof roleRes;
        }

        if (roleRes.error && isMissingRoleError(roleRes.error)) {
          // Graceful fallback before migration 0004 is applied
          setAdminSchemaReady(false);
          setIsAdmin(false);
          setCanCreateSpace(false);
          const fallbackRes = await supabase
            .from('allowed_emails')
            .select('email')
            .limit(1);

          if (fallbackRes.error) {
            if (!isAlreadyVerified) {
              setAllowlistStatus('error');
              setAllowlistError(fallbackRes.error.message);
            }
            return;
          }

          if (fallbackRes.data && fallbackRes.data.length > 0) {
            verifiedUserIdRef.current = activeUser.id;
            setOfflineCacheOwner(activeUser.id);
            writeCachedAllowlist(activeUser, 'member', false);
            setAllowlistStatus('allowed');
            setAllowlistError(null);
          } else {
            verifiedUserIdRef.current = null;
            clearCachedAllowlist();
            void clearOfflineCache(activeUser.id);
            setAllowlistStatus('denied');
            setAllowlistError(null);
          }
          return;
        }

        if (roleRes.error) {
          // On transient network errors while already verified, keep the user inside VaultMed
          if (!isAlreadyVerified) {
            setAllowlistStatus('error');
            setAllowlistError(roleRes.error.message);
          }
          return;
        }

        setAdminSchemaReady(true);
        if (roleRes.data && roleRes.data.length > 0) {
          const row = roleRes.data[0] as {
            email: string;
            role?: string;
            can_create_space?: boolean;
          };
          const role: AllowedEmailRole = row.role === 'admin' ? 'admin' : 'member';
          const canCreate = role === 'admin' || Boolean(row.can_create_space);
          verifiedUserIdRef.current = activeUser.id;
          setOfflineCacheOwner(activeUser.id);
          writeCachedAllowlist(activeUser, role, canCreate);
          setIsAdmin(role === 'admin');
          setCanCreateSpace(canCreate);
          setAllowlistStatus('allowed');
          setAllowlistError(null);
        } else {
          verifiedUserIdRef.current = null;
          clearCachedAllowlist();
          void clearOfflineCache(activeUser.id);
          setIsAdmin(false);
          setCanCreateSpace(false);
          setAllowlistStatus('denied');
          setAllowlistError(null);
        }
      } catch (err) {
        if (!isAlreadyVerified) {
          setAllowlistStatus('error');
          setAllowlistError(err instanceof Error ? err.message : 'Network error verifying access');
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    const clearSessionState = (wipeOffline = true) => {
      const prevUserId = verifiedUserIdRef.current;
      optimisticBootRef.current = false;
      verifiedUserIdRef.current = null;
      clearCachedAllowlist();
      clearSignedUrlCache();
      if (wipeOffline) {
        void clearOfflineCache(prevUserId);
      }
      setSession(null);
      setIsAdmin(false);
      setCanCreateSpace(false);
      setAllowlistStatus('idle');
      setAllowlistError(null);
      setAuthLoading(false);
    };

    const hydrateFromSupabase = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted) return;

        if (data.session) {
          const previousOwner = verifiedUserIdRef.current;
          if (previousOwner && previousOwner !== data.session.user.id) {
            // Different user logged in on the same device: wipe previous user's offline data
            void clearOfflineCache(previousOwner);
          }
          optimisticBootRef.current = false;
          setSession(data.session);
          setAuthLoading(false);
          const sameUser = data.session.user.id === verifiedUserIdRef.current;
          void checkAllowlist(data.session, { silent: sameUser });
          return;
        }

        // Only sign out if Supabase explicitly rejected the refresh token / session.
        // Temporary phone-wake races, Web Lock hiccups, or offline states keep the user inside.
        if (error && isPermanentAuthRejection(error)) {
          clearSessionState(true);
          return;
        }

        const offlineOrTransient =
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          isRetryableAuthError(error) ||
          optimisticBootRef.current;

        if (offlineOrTransient && optimisticBootRef.current) {
          setAuthLoading(false);
          return;
        }

        // Confirm localStorage genuinely has no stored session before clearing
        let hasStoredToken = false;
        if (supabaseAuthStorageKey) {
          try {
            hasStoredToken = Boolean(parseStoredSupabaseSession(localStorage.getItem(supabaseAuthStorageKey)));
          } catch {
            hasStoredToken = false;
          }
        }
        if (hasStoredToken) {
          setAuthLoading(false);
          return;
        }

        clearSessionState(false);
      } catch (err) {
        if (!mounted) return;
        if (isPermanentAuthRejection(err)) {
          clearSessionState(true);
          return;
        }
        setAuthLoading(false);
      }
    };

    void hydrateFromSupabase();

    const handleOnlineOrVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void hydrateFromSupabase();
      }
    };
    window.addEventListener('online', handleOnlineOrVisible);
    document.addEventListener('visibilitychange', handleOnlineOrVisible);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        clearSessionState(true);
        return;
      }
      if (!nextSession) {
        // NEVER sign out on INITIAL_SESSION/TOKEN_REFRESHED transient null!
        // Only SIGNED_OUT or explicit permanent rejection in hydrateFromSupabase clears session.
        return;
      }

      const previousOwner = verifiedUserIdRef.current;
      if (previousOwner && previousOwner !== nextSession.user.id) {
        void clearOfflineCache(previousOwner);
      }
      optimisticBootRef.current = false;
      setSession(nextSession);
      setAuthLoading(false);
      const sameUser = nextSession.user.id === verifiedUserIdRef.current;
      void checkAllowlist(nextSession, { silent: sameUser });
    });

    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnlineOrVisible);
      document.removeEventListener('visibilitychange', handleOnlineOrVisible);
      subscription.unsubscribe();
    };
  }, [checkAllowlist]);

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/`,
      },
    });
    if (error) throw error;
  }, []);

  const sendEmailOtp = useCallback(async (email: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: `${window.location.origin}/`,
      },
    });
    if (error) throw error;
  }, []);

  const verifyEmailOtp = useCallback(async (email: string, token: string) => {
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: token.trim(),
      type: 'email',
    });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    const prevUserId = verifiedUserIdRef.current ?? session?.user?.id ?? null;
    verifiedUserIdRef.current = null;
    clearCachedAllowlist();
    clearSignedUrlCache();
    await clearOfflineCache(prevUserId);
    await supabase.auth.signOut();
    setSession(null);
    setIsAdmin(false);
    setCanCreateSpace(false);
    setAllowlistStatus('idle');
  }, [session?.user?.id]);

  const recheckAllowlist = useCallback(
    async (options?: { silent?: boolean }) => {
      await checkAllowlist(session, options);
    },
    [checkAllowlist, session],
  );

  return (
    <AuthContext.Provider
      value={{
        configured: isSupabaseConfigured,
        session,
        user: session?.user ?? null,
        authLoading,
        allowlistStatus,
        allowlistError,
        isAdmin,
        canCreateSpace,
        adminSchemaReady,
        signInWithGoogle,
        sendEmailOtp,
        verifyEmailOtp,
        signOut,
        recheckAllowlist,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
