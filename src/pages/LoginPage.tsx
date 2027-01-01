import { useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Loader2, Mail, Moon, Sun, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { FADE_SLIDE_UP } from '../lib/motion';
import { applyThemeWithCircularWipe, HAPTIC } from '../lib/perfTier';
import { getSavedTheme, setTheme, type ThemeMode } from '../lib/theme';
import { hasSeenOrientation, OrientationFlow } from '../components/OrientationFlow';
import { BlurredIconSwap, CheckmarkDraw, ErrorShake } from '../components/ui/MicroInteractions';

export function LoginPage() {
  const { signInWithGoogle, sendEmailOtp, verifyEmailOtp } = useAuth();
  const [theme, setThemeState] = useState<ThemeMode>(() => getSavedTheme());
  const themeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [showOrientation, setShowOrientation] = useState(() => !hasSeenOrientation());
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [loading, setLoading] = useState<'google' | 'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorTick, setErrorTick] = useState(0);
  const [info, setInfo] = useState<string | null>(null);

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    HAPTIC.tick();
    applyThemeWithCircularWipe(themeBtnRef.current, () => {
      setTheme(next);
      setThemeState(next);
    });
  };

  const fail = (msg: string) => {
    setError(msg);
    setErrorTick((t) => t + 1);
    HAPTIC.reject();
  };

  const handleGoogle = async () => {
    setError(null);
    setLoading('google');
    try {
      await signInWithGoogle();
    } catch (err) {
      fail(toFriendlyErrorMessage(err, 'Could not open Google sign-in. Please try again.'));
      setLoading(null);
    }
  };

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      fail('Please enter a valid family email address.');
      return;
    }
    if (authMode === 'signup' && fullName.trim().length > 0) {
      try {
        localStorage.setItem('vaultmed_pending_signup_name', fullName.trim());
      } catch {
        // ignore storage errors
      }
    }
    setError(null);
    setInfo(null);
    setLoading('send');
    try {
      await sendEmailOtp(email);
      setStep('code');
      setInfo('Check your inbox for a 6-digit sign-in code.');
    } catch (err) {
      fail(toFriendlyErrorMessage(err, 'Could not send login code. Please try again.'));
    } finally {
      setLoading(null);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!otpCode.trim()) {
      fail('Enter the 6-digit code from your email.');
      return;
    }
    setError(null);
    setLoading('verify');
    try {
      await verifyEmailOtp(email, otpCode);
    } catch (err) {
      fail(toFriendlyErrorMessage(err, 'That code did not work. Please try again.'));
      setLoading(null);
    }
  };

  if (showOrientation) {
    return (
      <OrientationFlow
        onFinish={(intent) => {
          setShowOrientation(false);
          if (intent === 'signup') setAuthMode('signup');
          if (intent === 'login') setAuthMode('login');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--vm-canvas)] flex items-center justify-center px-4 pt-16 pb-8 sm:p-6 relative">
      <button
        ref={themeBtnRef}
        type="button"
        onClick={toggleTheme}
        className="absolute top-4 right-4 w-12 h-12 rounded-[12px] border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-muted)] cursor-pointer active:scale-[0.96] transition-transform"
        title={theme === 'dark' ? 'Switch to Morning Lagoon' : 'Switch to Clear Night'}
        aria-label={theme === 'dark' ? 'Switch to Morning Lagoon' : 'Switch to Clear Night'}
      >
        <BlurredIconSwap iconKey={theme}>
          {theme === 'dark' ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
        </BlurredIconSwap>
      </button>

      <motion.div
        {...FADE_SLIDE_UP}
        className="w-full max-w-md bg-[var(--vm-surface)] rounded-[20px] border border-[var(--vm-border)] shadow-[var(--vm-card-shadow)] p-6 space-y-5"
      >
        <div className="text-center space-y-2">
          <div className="w-16 h-16 mx-auto flex items-center justify-center">
            <svg width="64" height="64" viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <rect width="32" height="32" rx="8.3" fill="#158A9C" />
              <path
                d="M8.5 8.5C7.12 8.5 6 9.62 6 11V21.5C6 23.16 7.34 24.5 9 24.5H23C24.66 24.5 26 23.16 26 21.5V13.5C26 11.84 24.66 10.5 23 10.5H15.5C14.88 10.5 14.31 10.2 13.96 9.7L13.54 9.1C13.19 8.72 12.69 8.5 12.16 8.5H8.5Z"
                fill="#FFFFFF"
              />
              <path
                d="M16 21.7C15.72 21.7 15.46 21.59 15.27 21.4C12.75 19 11.1 17.3 11.1 15.35C11.1 13.86 12.24 12.7 13.68 12.7C14.58 12.7 15.42 13.14 16 13.86C16.58 13.14 17.42 12.7 18.32 12.7C19.76 12.7 20.9 13.86 20.9 15.35C20.9 17.3 19.25 19 16.73 21.4C16.54 21.59 16.28 21.7 16 21.7Z"
                fill="#F06B60"
              />
            </svg>
          </div>
          <h1 className="text-[26px] font-bold text-[var(--vm-text)] tracking-tight">VaultMed</h1>
          <p className="text-sm text-[var(--vm-text-muted)]">
            Your family&apos;s health reports, medicines, and lab trends in one calm pocket.
          </p>
        </div>

        {/* #21 Sliding Sign In / Create Account tabs */}
        {step === 'email' && (
          <div className="relative grid grid-cols-2 p-1 rounded-[12px] bg-[var(--vm-subtle)] border border-[var(--vm-border)]">
            <motion.div
              layoutId="authModePill"
              transition={{ type: 'spring', stiffness: 520, damping: 38 }}
              className="absolute inset-y-1 w-[calc(50%-4px)] rounded-[10px] bg-[var(--vm-surface)] border border-[var(--vm-border)]"
              style={{ left: authMode === 'login' ? 4 : 'calc(50%)' }}
            />
            <button
              type="button"
              onClick={() => { setAuthMode('login'); setError(null); }}
              className={`relative z-10 h-10 rounded-[10px] text-[13px] font-semibold cursor-pointer ${
                authMode === 'login' ? 'text-[var(--vm-accent-text)]' : 'text-[var(--vm-text-muted)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('signup'); setError(null); }}
              className={`relative z-10 h-10 rounded-[10px] text-[13px] font-semibold cursor-pointer ${
                authMode === 'signup' ? 'text-[var(--vm-accent-text)]' : 'text-[var(--vm-text-muted)]'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={loading !== null}
          onClick={() => void handleGoogle()}
          className="w-full h-12 rounded-[12px] border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text)] font-semibold text-sm inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 active:scale-[0.98] transition-transform"
        >
          {loading === 'google' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
          )}
          Continue with Google
        </button>

        <div className="flex items-center gap-3 text-[12px] text-[var(--vm-text-muted)]">
          <div className="h-px flex-1 bg-[var(--vm-border)]" />
          <span>or with email</span>
          <div className="h-px flex-1 bg-[var(--vm-border)]" />
        </div>

        <ErrorShake shakeKey={errorTick}>
          {step === 'email' ? (
            <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-3">
              {authMode === 'signup' && (
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--vm-text-secondary)]">Your full name</span>
                  <div className="relative">
                    <User className="w-4 h-4 text-[var(--vm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Kaliprasan Satpathy"
                      className="w-full h-12 pl-10 pr-3 rounded-[12px] border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] text-sm text-[var(--vm-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vm-accent)]/30"
                    />
                  </div>
                </label>
              )}
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-[var(--vm-text-secondary)]">Family email</span>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--vm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    autoComplete="email"
                    enterKeyHint="send"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full h-12 pl-10 pr-3 rounded-[12px] border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] text-sm text-[var(--vm-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vm-accent)]/30"
                  />
                </div>
              </label>
              <button
                type="submit"
                disabled={loading !== null}
                className="w-full h-[52px] rounded-[12px] bg-[var(--vm-accent)] text-[var(--vm-on-accent)] font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 active:scale-[0.98] transition-transform"
              >
                {loading === 'send' && <Loader2 className="w-4 h-4 animate-spin" />}
                {authMode === 'signup' ? 'Send Verification Code' : 'Send Sign-In Code'}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3">
              <div className="text-[12px] text-[var(--vm-text-muted)]">
                Sent to <strong className="text-[var(--vm-text)]">{email}</strong>.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtpCode('');
                    setInfo(null);
                  }}
                  className="text-[var(--vm-accent-text)] font-semibold underline cursor-pointer"
                >
                  Change
                </button>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-[var(--vm-text-secondary)]">6-digit code</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  enterKeyHint="done"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="123456"
                  className="w-full h-12 px-3 rounded-[12px] border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] text-center text-lg tracking-widest tabular-nums text-[var(--vm-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vm-accent)]/30"
                />
              </label>
              <button
                type="submit"
                disabled={loading !== null}
                className="w-full h-[52px] rounded-[12px] bg-[var(--vm-accent)] text-[var(--vm-on-accent)] font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 active:scale-[0.98] transition-transform"
              >
                {loading === 'verify' && <Loader2 className="w-4 h-4 animate-spin" />}
                Verify &amp; Open Vault
              </button>
            </form>
          )}
        </ErrorShake>

        {info && (
          <div className="flex items-center gap-2 rounded-[12px] bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] p-3 text-[12px] text-[var(--vm-accent-fg)]">
            <CheckmarkDraw size={16} className="shrink-0" />
            <span>{info}</span>
          </div>
        )}

        {error && (
          <div className="rounded-[12px] bg-[var(--vm-rose-bg)] border border-[var(--vm-rose-border)] p-3 text-[12px] font-medium text-[var(--vm-rose-fg)]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between pt-1 text-[12px] text-[var(--vm-text-muted)]">
          <span>Only invited family emails can sign in.</span>
          <button
            type="button"
            onClick={() => setShowOrientation(true)}
            className="text-[var(--vm-accent-text)] font-semibold hover:underline cursor-pointer"
          >
            Tour app
          </button>
        </div>
      </motion.div>
    </div>
  );
}
