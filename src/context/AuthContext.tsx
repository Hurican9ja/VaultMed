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
  isRetryableAuthError,
  parseStoredSupabaseSession,
} from '../lib/authBoot';
import { isSupabaseConfigured, supabase, supabaseAuthStorageKey } from '../lib/supabase';
import { clearSignedUrlCache } from '../lib/storage';
import type { AllowedEmailRole } from '../lib/types';

type AllowlistStatus = 'idle' | 'checking' | 'allowed' | 'denied' | 'error';

const ALLOWLIST_CACHE_KEY = 'vaultmed_allowlist_ok_v1';

interface CachedAllowlistEntry {
  userId: string;
  email: string;
  role?: AllowedEmailRole;
}

function isMissingRoleError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('role');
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
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedAllowlist(user: User, role?: AllowedEmailRole): void {
  try {
    localStorage.setItem(
      ALLOWLIST_CACHE_KEY,
      JSON.stringify({ userId: user.id, email: (user.email ?? '').toLowerCase(), role }),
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
        const roleRes = await supabase
          .from('allowed_emails')
          .select('email, role')
          .eq('email', activeEmail)
          .limit(1);

        if (roleRes.error && isMissingRoleError(roleRes.error)) {
          // Graceful fallback before migration 0004 is applied
          setAdminSchemaReady(false);
          setIsAdmin(false);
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
            writeCachedAllowlist(activeUser, 'member');
            setAllowlistStatus('allowed');
            setAllowlistError(null);
          } else {
            verifiedUserIdRef.current = null;
            clearCachedAllowlist();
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
          const row = roleRes.data[0] as { email: string; role?: string };
          const role: AllowedEmailRole = row.role === 'admin' ? 'admin' : 'member';
          verifiedUserIdRef.current = activeUser.id;
          writeCachedAllowlist(activeUser, role);
          setIsAdmin(role === 'admin');
          setAllowlistStatus('allowed');
          setAllowlistError(null);
        } else {
          verifiedUserIdRef.current = null;
          clearCachedAllowlist();
          setIsAdmin(false);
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

    const clearSessionState = () => {
      optimisticBootRef.current = false;
      verifiedUserIdRef.current = null;
      clearCachedAllowlist();
      clearSignedUrlCache();
      setSession(null);
      setIsAdmin(false);
      setAllowlistStatus('idle');
      setAllowlistError(null);
      setAuthLoading(false);
    };

    const hydrateFromSupabase = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted) return;

        if (data.session) {
          optimisticBootRef.current = false;
          setSession(data.session);
          setAuthLoading(false);
          const sameUser = data.session.user.id === verifiedUserIdRef.current;
          void checkAllowlist(data.session, { silent: sameUser });
          return;
        }

        const offlineOrTransient =
          (typeof navigator !== 'undefined' && !navigator.onLine) || isRetryableAuthError(error);
        if (optimisticBootRef.current && offlineOrTransient) {
          // Keep returning verified user inside VaultMed so offline hospital records remain accessible
          setAuthLoading(false);
          return;
        }

        clearSessionState();
      } catch (err) {
        if (!mounted) return;
        const offlineOrTransient =
          (typeof navigator !== 'undefined' && !navigator.onLine) || isRetryableAuthError(err);
        if (optimisticBootRef.current && offlineOrTransient) {
          setAuthLoading(false);
          return;
        }
        setAuthLoading(false);
      }
    };

    void hydrateFromSupabase();

    const handleOnline = () => {
      if (optimisticBootRef.current) {
        void hydrateFromSupabase();
      }
    };
    window.addEventListener('online', handleOnline);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        clearSessionState();
        return;
      }
      if (!nextSession) {
        if (
          event === 'INITIAL_SESSION' &&
          optimisticBootRef.current &&
          typeof navigator !== 'undefined' &&
          !navigator.onLine
        ) {
          return;
        }
        clearSessionState();
        return;
      }

      optimisticBootRef.current = false;
      setSession(nextSession);
      setAuthLoading(false);
      const sameUser = nextSession.user.id === verifiedUserIdRef.current;
      void checkAllowlist(nextSession, { silent: sameUser });
    });

    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnline);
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
    verifiedUserIdRef.current = null;
    clearCachedAllowlist();
    clearSignedUrlCache();
    await supabase.auth.signOut();
    setSession(null);
    setIsAdmin(false);
    setAllowlistStatus('idle');
  }, []);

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
