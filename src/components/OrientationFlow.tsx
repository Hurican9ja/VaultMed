import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, BarChart3, FileText, Globe, Lock, Sparkles, Users } from 'lucide-react';
import { EASE_OUT, SPRING_SNAPPY } from '../lib/motion';
import { isFullPerf } from '../lib/perfTier';
import { WordReveal } from './ui/MicroInteractions';

const ORIENTATION_KEY = 'vaultmed_orientation_done_v1';

export function hasSeenOrientation(): boolean {
  try {
    return localStorage.getItem(ORIENTATION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOrientationSeen(): void {
  try {
    localStorage.setItem(ORIENTATION_KEY, '1');
  } catch {
    // ignore storage quota errors
  }
}

interface Slide {
  id: string;
  title: string;
  body: string;
  visual: React.ReactNode;
}

function CarePocketSvg({ size = 84 }: { size?: number }) {
  return (
    <img
      src="/mark.svg"
      alt=""
      width={size}
      height={size}
      className="vm-brand-mark rounded-2xl shadow-xs shrink-0"
      aria-hidden="true"
    />
  );
}

const SLIDES: Slide[] = [
  {
    id: 'welcome',
    title: "All your family's health, in one calm pocket",
    body: 'Keep lab reports, prescriptions, scans, and bills together — ready offline even at the clinic.',
    visual: (
      <motion.div
        initial={{ scale: 0.88, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={SPRING_SNAPPY}
      >
        <CarePocketSvg size={92} />
      </motion.div>
    ),
  },
  {
    id: 'scan',
    title: "Snap a report. We'll read the details.",
    body: 'Take a photo or share from WhatsApp. AI pulls dates, doctors, medicines, and lab values for you.',
    visual: (
      <div className="flex items-center justify-center gap-3 w-full max-w-[260px]">
        <motion.div
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.3, ease: EASE_OUT }}
          className="w-[108px] rounded-[16px] bg-[var(--vm-surface)] border border-[var(--vm-border)] shadow-xs p-3 space-y-2 text-left"
        >
          <div className="w-7 h-7 rounded-[8px] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-text)] flex items-center justify-center">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="h-2 w-14 rounded-full bg-[var(--vm-border-strong)]" />
          <div className="h-2 w-10 rounded-full bg-[var(--vm-border)]" />
        </motion.div>
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.1, duration: 0.28, ease: EASE_OUT }}
          className="w-8 h-8 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-text)] flex items-center justify-center shrink-0"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
        </motion.div>
        <motion.div
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.16, duration: 0.3, ease: EASE_OUT }}
        >
          <CarePocketSvg size={64} />
        </motion.div>
      </div>
    ),
  },
  {
    id: 'sharing',
    title: 'You choose who sees each report',
    body: 'Share everyday records with Everyone, keep personal ones in My Circle, or lock sensitive files as Only Me.',
    visual: (
      <div className="flex flex-col gap-2 w-full max-w-[240px]">
        {[
          { icon: Globe, label: 'Everyone', note: 'All family accounts' },
          { icon: Users, label: 'My Circle', note: 'Only people you pick' },
          { icon: Lock, label: 'Only Me', note: 'Private to you' },
        ].map((item, idx) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: idx * 0.08, duration: 0.24, ease: EASE_OUT }}
            className="flex items-center gap-3 rounded-[12px] bg-[var(--vm-subtle)] border border-[var(--vm-border)] px-3 py-2"
          >
            <item.icon className="w-4 h-4 text-[var(--vm-accent-text)] shrink-0" />
            <div className="text-left">
              <div className="text-[13px] font-semibold text-[var(--vm-text)]">{item.label}</div>
              <div className="text-[12px] text-[var(--vm-text-muted)]">{item.note}</div>
            </div>
          </motion.div>
        ))}
      </div>
    ),
  },
  {
    id: 'doctor',
    title: 'Ready for every doctor visit',
    body: 'Show a crisp Doctor Card with medicines & conditions, track lab trends over time, and get pill reminders.',
    visual: (
      <div className="w-full max-w-[240px] rounded-[20px] bg-[var(--vm-surface)] border border-[var(--vm-border)] p-4 flex items-center gap-3">
        <div className="w-12 h-12 rounded-[12px] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-text)] flex items-center justify-center shrink-0">
          <BarChart3 className="w-6 h-6" />
        </div>
        <div className="text-left">
          <div className="text-[15px] font-bold text-[var(--vm-text)] tabular-nums">Doctor Card</div>
          <div className="text-[12px] text-[var(--vm-text-muted)]">Trends · Meds · Visits</div>
        </div>
      </div>
    ),
  },
];

export function OrientationFlow({
  onFinish,
  replayMode = false,
}: {
  onFinish: (intent: 'signup' | 'login' | 'close') => void;
  replayMode?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const full = isFullPerf();
  const isLast = index === SLIDES.length - 1;
  const slide = SLIDES[index] ?? SLIDES[0]!;

  const finish = (intent: 'signup' | 'login' | 'close') => {
    markOrientationSeen();
    onFinish(intent);
  };

  return (
    <div className="min-h-screen bg-[var(--vm-canvas)] flex flex-col items-center justify-between px-4 py-6 sm:p-8">
      <header className="w-full max-w-md flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CarePocketSvg size={28} />
          <span className="text-[15px] font-bold text-[var(--vm-text)]">VaultMed</span>
        </div>
        {(!isLast || replayMode) && (
          <button
            type="button"
            onClick={() => finish(replayMode ? 'close' : 'login')}
            className="min-h-11 px-3 rounded-[12px] text-[13px] font-semibold text-[var(--vm-text-muted)] hover:bg-[var(--vm-subtle)] cursor-pointer"
          >
            {replayMode ? 'Close' : 'Skip'}
          </button>
        )}
      </header>

      <main className="w-full max-w-md flex-1 flex flex-col items-center justify-center py-8 text-center">
        <AnimatePresence mode="wait">
          <motion.div
            key={slide.id}
            initial={full ? { opacity: 0, x: 24, scale: 0.96 } : { opacity: 0 }}
            animate={full ? { opacity: 1, x: 0, scale: 1 } : { opacity: 1 }}
            exit={full ? { opacity: 0, x: -24, scale: 0.96 } : { opacity: 0 }}
            transition={{ duration: full ? 0.24 : 0.12, ease: EASE_OUT }}
            className="w-full flex flex-col items-center gap-8"
          >
            <div className="min-h-[196px] w-full flex items-center justify-center">{slide.visual}</div>
            <div className="space-y-3 max-w-sm">
              <h1 className="text-[26px] leading-[1.2] font-bold text-[var(--vm-text)] tracking-tight">
                <WordReveal text={slide.title} />
              </h1>
              <p className="text-[15px] leading-[1.5] text-[var(--vm-text-muted)]">
                {slide.body}
              </p>
            </div>
          </motion.div>
        </AnimatePresence>
      </main>

      <div className="w-full max-w-md space-y-3">
        <div className="flex items-center justify-center" role="tablist" aria-label="Onboarding steps">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Slide ${i + 1}`}
              aria-selected={i === index}
              role="tab"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vm-accent)]"
            >
              <span
                className={`h-2 rounded-full transition-[width,background-color] duration-200 ${
                  i === index
                    ? 'w-7 bg-[var(--vm-accent)]'
                    : 'w-2 bg-[var(--vm-border-strong)]'
                }`}
              />
            </button>
          ))}
        </div>

        {isLast ? (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => finish(replayMode ? 'close' : 'signup')}
              className="w-full h-[52px] rounded-[12px] bg-[var(--vm-accent)] text-[var(--vm-on-accent)] font-semibold text-[15px] hover:opacity-95 active:scale-[0.98] transition-transform cursor-pointer"
            >
              {replayMode ? 'Done' : 'Create Account'}
            </button>
            {!replayMode && (
              <button
                type="button"
                onClick={() => finish('login')}
                className="w-full h-12 rounded-[12px] bg-[var(--vm-surface)] border border-[var(--vm-border-strong)] text-[var(--vm-text)] font-semibold text-[14px] hover:bg-[var(--vm-subtle)] active:scale-[0.98] transition-transform cursor-pointer"
              >
                I already have an account
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIndex((i) => Math.min(SLIDES.length - 1, i + 1))}
            className="w-full h-[52px] rounded-[12px] bg-[var(--vm-accent)] text-[var(--vm-on-accent)] font-semibold text-[15px] flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span>Next</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
