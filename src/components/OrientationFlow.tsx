import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, BarChart3, Lock, Users, Globe } from 'lucide-react';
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
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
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
      <div className="relative flex items-center justify-center w-32 h-24">
        <motion.div
          initial={{ y: -18, opacity: 0, rotate: -4 }}
          animate={{ y: 0, opacity: 1, rotate: -2 }}
          transition={{ duration: 0.5, ease: EASE_OUT }}
          className="absolute top-0 w-16 h-12 rounded-[12px] bg-[var(--vm-surface)] border border-[var(--vm-border-strong)] shadow-xs"
        />
        <div className="relative z-10 mt-6">
          <CarePocketSvg size={68} />
        </div>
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
      <div className="w-full max-w-md flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CarePocketSvg size={28} />
          <span className="text-[15px] font-bold text-[var(--vm-text)]">VaultMed</span>
        </div>
        <button
          type="button"
          onClick={() => finish(replayMode ? 'close' : 'login')}
          className="h-10 px-3 rounded-[12px] text-[13px] font-semibold text-[var(--vm-text-muted)] hover:bg-[var(--vm-subtle)] cursor-pointer"
        >
          {replayMode ? 'Close' : 'Skip'}
        </button>
      </div>

      <div className="w-full max-w-md flex-1 flex flex-col items-center justify-center py-8 text-center">
        <AnimatePresence mode="wait">
          <motion.div
            key={slide.id}
            initial={full ? { opacity: 0, x: 24, scale: 0.96 } : { opacity: 0 }}
            animate={full ? { opacity: 1, x: 0, scale: 1 } : { opacity: 1 }}
            exit={full ? { opacity: 0, x: -24, scale: 0.96 } : { opacity: 0 }}
            transition={{ duration: full ? 0.24 : 0.12, ease: EASE_OUT }}
            className="w-full flex flex-col items-center gap-6"
          >
            <div className="h-36 flex items-center justify-center">{slide.visual}</div>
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
      </div>

      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-center gap-2" role="tablist" aria-label="Onboarding steps">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Slide ${i + 1}`}
              aria-selected={i === index}
              role="tab"
              className={`h-2 rounded-full transition-[width,background-color] duration-200 cursor-pointer ${
                i === index
                  ? 'w-7 bg-[var(--vm-accent)]'
                  : 'w-2 bg-[var(--vm-border-strong)]'
              }`}
            />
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
