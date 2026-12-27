import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildWhatsAppRequestUrl,
  fetchMyAccessRequest,
  submitAccessRequest,
} from '../lib/accessRequests';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import type { AccessRequestRow } from '../lib/types';
import { LoginPage } from '../pages/LoginPage';

function DeniedAccessScreen() {
  const { user, session, signOut, recheckAllowlist } = useAuth();
  const email = (user?.email ?? '').toLowerCase();
  const suggestedName =
    typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : typeof user?.user_metadata?.name === 'string'
        ? user.user_metadata.name
        : '';

  const [loadingReq, setLoadingReq] = useState(true);
  const [supported, setSupported] = useState(true);
  const [request, setRequest] = useState<AccessRequestRow | null>(null);
  const [name, setName] = useState(suggestedName);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!email) {
      setLoadingReq(false);
      return;
    }
    let cancelled = false;
    fetchMyAccessRequest(email)
      .then((res) => {
        if (cancelled) return;
        setSupported(res.supported);
        setRequest(res.request);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(toFriendlyErrorMessage(err, 'Could not check your request status.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingReq(false);
      });

    return () => {
      cancelled = true;
    };
  }, [email]);

  // Silently check every 10s while waiting so approval unlocks automatically without refreshing
  useEffect(() => {
    if (request?.status !== 'pending') return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void recheckAllowlist({ silent: true });
      }
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [request?.status, recheckAllowlist]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setError(null);
    setSubmitting(true);
    try {
      const saved = await submitAccessRequest({
        email: user.email,
        userId: user.id,
        requesterName: name,
        note,
        accessToken: session?.access_token ?? null,
      });
      setRequest(saved);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not send request. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualCheck = async () => {
    setChecking(true);
    setError(null);
    try {
      await recheckAllowlist({ silent: true });
      if (email && supported) {
        const res = await fetchMyAccessRequest(email);
        setRequest(res.request);
      }
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not check right now.'));
    } finally {
      setChecking(false);
    }
  };

  if (loadingReq) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
        <p className="text-sm font-medium">Checking access…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-5">
        {request?.status === 'pending' ? (
          <>
            <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
              <Clock className="w-6 h-6 animate-pulse" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-slate-900">Request sent!</h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Waiting for the family admin to approve <strong>{email}</strong>. Once approved,
                this screen will open automatically — no need to refresh.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Checking automatically every 10 seconds…</span>
            </div>
            <div className="space-y-2">
              <a
                href={buildWhatsAppRequestUrl(email, request.requester_name || name)}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                Tell Admin on WhatsApp
              </a>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void handleManualCheck()}
                  className="min-h-11 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                >
                  {checking ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  )}
                  Check Now
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="min-h-11 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Switch Account
                </button>
              </div>
            </div>
          </>
        ) : request?.status === 'declined' ? (
          <>
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-slate-900">Access not approved</h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your request for <strong>{email}</strong> was not approved. Please speak to the
                family admin if you think this is a mistake.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full min-h-12 px-4 rounded-xl border border-slate-200 text-slate-800 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              Use a Different Account
            </button>
          </>
        ) : supported ? (
          <>
            <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
              <UserPlus className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-slate-900">Ask Family Admin to Let You In</h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                We found your email: <strong>{email}</strong>. Tap below to ask the family admin
                to approve you.
              </p>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700">
                  Your Name or Relation (optional)
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Papa, Mom, Nani"
                  className="w-full min-h-12 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700">Short Note (optional)</span>
                <input
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Need to view lab reports"
                  className="w-full min-h-12 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                )}
                Request Access
              </button>
            </form>

            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full min-h-11 px-4 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              Use a Different Account
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 text-amber-700">
              <ShieldAlert className="w-7 h-7 shrink-0" aria-hidden="true" />
              <h1 className="text-lg font-semibold text-slate-900">Not invited yet</h1>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              <strong>{email}</strong> has not been added to this family account yet. Send it to
              the family admin on WhatsApp so they can add you in Settings.
            </p>
            <div className="space-y-2">
              <a
                href={buildWhatsAppRequestUrl(email, suggestedName)}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                Tell Admin on WhatsApp
              </a>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleManualCheck()}
                  className="min-h-11 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  Check Again
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="min-h-11 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Switch Account
                </button>
              </div>
            </div>
          </>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { configured, user, authLoading, allowlistStatus, allowlistError, signOut, recheckAllowlist } =
    useAuth();

  if (!configured) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center gap-3 text-teal-700">
            <ShieldAlert className="w-7 h-7 shrink-0" />
            <h1 className="text-xl font-semibold text-slate-900">Finish Setup to Start</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            VaultMed keeps all family records private. Add your Supabase settings in{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800">.env</code> to
            connect your family account.
          </p>
        </div>
      </div>
    );
  }

  if (authLoading || (user && (allowlistStatus === 'idle' || allowlistStatus === 'checking'))) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
        <p className="text-sm font-medium">Opening VaultMed…</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (allowlistStatus === 'error') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center gap-3 text-rose-700">
            <ShieldAlert className="w-7 h-7 shrink-0" />
            <h1 className="text-lg font-semibold text-slate-900">Could not connect</h1>
          </div>
          <p className="text-sm text-slate-600">
            {toFriendlyErrorMessage(
              allowlistError,
              'Could not check your family access right now. Check your internet and try again.',
            )}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void recheckAllowlist()}
              className="flex-1 min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 text-white font-medium text-sm hover:bg-teal-800 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" /> Try Again
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-11 px-4 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 text-slate-700 font-medium text-sm hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (allowlistStatus === 'denied') {
    return <DeniedAccessScreen />;
  }

  return <>{children}</>;
}
