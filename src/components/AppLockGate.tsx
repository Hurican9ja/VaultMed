import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Lock, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  clearAppLockPin,
  getAppLockTimeoutMinutes,
  isAppLockEnabled,
  verifyAppLockPin,
} from '../lib/offlineCrypto';

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;

export function AppLockGate({ children }: { children: ReactNode }) {
  const { signOut, user } = useAuth();
  const [locked, setLocked] = useState<boolean>(() => isAppLockEnabled());
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [checking, setChecking] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (!isAppLockEnabled()) return;
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible' && hiddenAtRef.current !== null) {
        const elapsedMs = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (elapsedMs >= getAppLockTimeoutMinutes() * 60 * 1000) {
          setPin('');
          setError(null);
          setLocked(true);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = window.setInterval(() => {
      setCooldownLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldownLeft]);

  if (!locked) {
    return <>{children}</>;
  }

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (cooldownLeft > 0 || !pin.trim()) return;
    setChecking(true);
    setError(null);
    const ok = await verifyAppLockPin(pin);
    setChecking(false);

    if (ok) {
      setLocked(false);
      setPin('');
      setAttempts(0);
      return;
    }

    const nextAttempts = attempts + 1;
    setPin('');
    if (nextAttempts >= MAX_ATTEMPTS) {
      setAttempts(0);
      setCooldownLeft(COOLDOWN_SECONDS);
      setError(`Too many wrong tries. Wait ${COOLDOWN_SECONDS} seconds before trying again.`);
    } else {
      setAttempts(nextAttempts);
      setError(`Wrong PIN (${MAX_ATTEMPTS - nextAttempts} tries left).`);
    }
  };

  const handleForgotPin = async () => {
    clearAppLockPin();
    await signOut();
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-5 text-center">
        <div className="w-14 h-14 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-slate-900">VaultMed is Locked</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Enter your App Lock PIN to open saved health records
            {user?.email ? ` for ${user.email}` : ''}.
          </p>
        </div>

        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3.5">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={pin}
            disabled={cooldownLeft > 0 || checking}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="••••"
            aria-label="App Lock PIN"
            autoFocus
            className="w-full min-h-13 rounded-2xl border border-slate-200 px-4 text-center text-2xl tracking-[0.45em] tabular-nums"
          />

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={cooldownLeft > 0 || checking || pin.length < 4}
            className="w-full min-h-12 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            {cooldownLeft > 0 ? `Wait ${cooldownLeft}s…` : 'Unlock VaultMed'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => void handleForgotPin()}
          className="w-full min-h-10 px-3 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Forgot PIN? Sign out &amp; wipe offline copies
        </button>
      </div>
    </div>
  );
}
