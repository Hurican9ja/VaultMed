import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Loader2, Mail, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { FADE_SLIDE_UP } from '../lib/motion';
import { getSavedTheme, setTheme, type ThemeMode } from '../lib/theme';

export function LoginPage() {
  const { signInWithGoogle, sendEmailOtp, verifyEmailOtp } = useAuth();
  const [theme, setThemeState] = useState<ThemeMode>(() => getSavedTheme());
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [loading, setLoading] = useState<'google' | 'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeState(next);
  };

  const handleGoogle = async () => {
    setError(null);
    setLoading('google');
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not open Google sign-in. Please try again.'));
      setLoading(null);
    }
  };

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    setInfo(null);
    setLoading('send');
    try {
      await sendEmailOtp(email);
      setStep('code');
      setInfo('Check your inbox for a sign-in link or 6-digit code.');
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not send login code. Please try again.'));
    } finally {
      setLoading(null);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!otpCode.trim()) return;
    setError(null);
    setLoading('verify');
    try {
      await verifyEmailOtp(email, otpCode);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'That code did not work. Please try again.'));
      setLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 pt-18 pb-8 sm:p-6 relative">
      <button
        type="button"
        onClick={toggleTheme}
        className="absolute top-4 right-4 w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
        title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      >
        {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
      </button>
      <motion.div
        {...FADE_SLIDE_UP}
        className="w-full max-w-md bg-[var(--vm-surface)] rounded-3xl border border-[var(--vm-border)] shadow-[var(--vm-card-shadow)] p-6 sm:p-8 space-y-6"
      >
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-teal-700 text-white flex items-center justify-center mx-auto shadow-xs">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">VaultMed</h1>
          <p className="text-sm text-slate-500">
            Private family health records. Only invited family members can sign in.
          </p>
        </div>

        <button
          type="button"
          disabled={loading !== null}
          onClick={() => void handleGoogle()}
          className="w-full min-h-12 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium text-sm inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
        >
          {loading === 'google' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
          )}
          Continue with Google
        </button>

        <div className="flex items-center gap-3 text-xs text-slate-500">
          <div className="h-px flex-1 bg-slate-200" />
          <span>or sign in with email</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        {step === 'email' ? (
          <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-700">Family email</span>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  autoComplete="email"
                  enterKeyHint="send"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full min-h-12 pl-10 pr-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>
            </label>
            <button
              type="submit"
              disabled={loading !== null}
              className="w-full min-h-12 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-medium text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading === 'send' && <Loader2 className="w-4 h-4 animate-spin" />}
              Send login link / code
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
            <div className="text-xs text-slate-600">
              Sent to <strong>{email}</strong>.{' '}
              <button
                type="button"
                onClick={() => {
                  setStep('email');
                  setOtpCode('');
                  setInfo(null);
                }}
                className="text-teal-700 font-medium underline cursor-pointer"
              >
                Change
              </button>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-700">6-digit code</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="done"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="123456"
                className="w-full min-h-12 px-3 rounded-xl border border-slate-200 bg-white text-center text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
            </label>
            <button
              type="submit"
              disabled={loading !== null}
              className="w-full min-h-12 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-medium text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading === 'verify' && <Loader2 className="w-4 h-4 animate-spin" />}
              Verify &amp; sign in
            </button>
          </form>
        )}

        {info && (
          <div className="flex items-start gap-2 rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-teal-700" />
            <span>{info}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3.5 text-xs text-slate-700 space-y-1">
          <div className="font-semibold text-teal-900">New family member?</div>
          <p className="leading-relaxed">
            Don&apos;t know your email? Just tap <strong>Continue with Google</strong> above. We&apos;ll
            detect your email automatically and let you ask the family admin in 1 tap.
          </p>
        </div>

        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer font-medium text-slate-600 py-2 min-h-10 flex items-center justify-center">
            Need help signing in?
          </summary>
          <p className="mt-2 leading-relaxed text-center">
            1. Tap <strong>Continue with Google</strong> and pick your account.<br />
            2. If you aren&apos;t added yet, tap <strong>Request Access</strong> and wait for approval — it opens automatically.
          </p>
        </details>

        <p className="text-xs text-center text-slate-500">
          Your reports stay private and are never shown to the public.
        </p>
      </motion.div>
    </div>
  );
}
