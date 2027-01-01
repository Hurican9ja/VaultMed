import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT, SPRING_SNAPPY } from '../../lib/motion';
import { HAPTIC, isFullPerf } from '../../lib/perfTier';

/** #12 Rolling numeric counter (tabular-nums, instant on low-end / reduced motion). */
export function RollingNumber({
  value,
  className = '',
}: {
  value: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const start = prevRef.current;
    prevRef.current = value;
    if (!isFullPerf() || start === value) {
      setDisplay(value);
      return;
    }
    const duration = 420;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(start + (value - start) * eased));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={`tabular-nums ${className}`}>{display}</span>;
}

/** #18 Animated stroke checkmark draw (SVG pathLength). */
export function CheckmarkDraw({
  size = 20,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  const animate = isFullPerf();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <motion.path
        d="M5 13l4 4L19 7"
        initial={animate ? { pathLength: 0, opacity: 0.4 } : false}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.28, ease: EASE_OUT }}
      />
    </svg>
  );
}

/** #2 Hold-to-delete button with linear progress fill (prevents accidental permanent deletes). */
export function HoldToConfirmButton({
  label,
  holdingLabel = 'Keep holding…',
  holdMs = 1100,
  onConfirm,
  disabled = false,
  className = '',
}: {
  label: string;
  holdingLabel?: string;
  holdMs?: number;
  onConfirm: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef(0);

  const stop = () => {
    setHolding(false);
    setProgress(0);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => stop, []);

  const begin = () => {
    if (disabled) return;
    setHolding(true);
    HAPTIC.detent();
    startRef.current = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - startRef.current) / holdMs);
      setProgress(p);
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    timerRef.current = window.setTimeout(() => {
      HAPTIC.success();
      stop();
      onConfirm();
    }, holdMs);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) begin();
      }}
      onKeyUp={stop}
      className={`relative overflow-hidden select-none rounded-[12px] h-12 px-4 font-semibold text-sm border border-[var(--vm-rose-border)] bg-[var(--vm-rose-bg)] text-[var(--vm-rose-fg)] vm-press disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 origin-left bg-[var(--vm-rose-fg)]/20 pointer-events-none"
        style={{ transform: `scaleX(${progress})` }}
      />
      <span className="relative z-10">{holding ? holdingLabel : label}</span>
    </button>
  );
}

/** #24 Error shake container for invalid OTP / email / required fields. */
export function ErrorShake({
  shakeKey,
  children,
  className = '',
}: {
  shakeKey: number | string | null | undefined;
  children: React.ReactNode;
  className?: string;
}) {
  const full = isFullPerf();
  return (
    <motion.div
      key={shakeKey ?? 'idle'}
      initial={false}
      animate={shakeKey && full ? { x: [0, -8, 8, -5, 5, -2, 2, 0] } : { x: 0 }}
      transition={{ duration: 0.34, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** #8 Blurred icon swap (opacity-only crossfade on low-end phones). */
export function BlurredIconSwap({
  iconKey,
  children,
  className = '',
}: {
  iconKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  const full = isFullPerf();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={iconKey}
        initial={full ? { opacity: 0, scale: 0.85, filter: 'blur(4px)' } : { opacity: 0 }}
        animate={full ? { opacity: 1, scale: 1, filter: 'blur(0px)' } : { opacity: 1 }}
        exit={full ? { opacity: 0, scale: 0.85, filter: 'blur(4px)' } : { opacity: 0 }}
        transition={{ duration: full ? 0.18 : 0.1, ease: EASE_OUT }}
        className={`inline-flex items-center justify-center ${className}`}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

/** #13 Readable word/line pull-in (adapted for medical clarity — zero scrambled letters). */
export function WordReveal({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const full = isFullPerf();
  if (!full) return <span className={className}>{text}</span>;
  const words = text.split(' ');
  return (
    <span className={className}>
      {words.map((word, idx) => (
        <motion.span
          key={`${word}-${idx}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: Math.min(idx * 0.025, 0.35), ease: EASE_OUT }}
          className="inline-block mr-[0.28em]"
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
}

/** #15 Avatar fan-out stack (fans open on hover on PC, tap on mobile). */
export function AvatarFanStack({
  people,
  maxVisible = 4,
}: {
  people: Array<{ id: string; name: string; initials: string; avatarUrl?: string | null }>;
  maxVisible?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = people.slice(0, maxVisible);
  const overflow = Math.max(0, people.length - maxVisible);

  return (
    <div
      className="inline-flex items-center cursor-pointer select-none"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onClick={() => setExpanded((v) => !v)}
      title={people.map((p) => p.name).join(', ')}
    >
      {shown.map((person, idx) => (
        <motion.div
          key={person.id}
          animate={{ x: expanded ? idx * 14 : 0 }}
          transition={SPRING_SNAPPY}
          className={`${idx === 0 ? '' : '-ml-2.5'} w-7 h-7 rounded-full border-2 border-[var(--vm-surface)] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-text)] flex items-center justify-center text-[12px] font-bold overflow-hidden shrink-0`}
        >
          {person.avatarUrl ? (
            <img src={person.avatarUrl} alt={person.name} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            person.initials
          )}
        </motion.div>
      ))}
      {overflow > 0 && (
        <motion.div
          animate={{ x: expanded ? shown.length * 14 : 0 }}
          transition={SPRING_SNAPPY}
          className="-ml-2.5 w-7 h-7 rounded-full border-2 border-[var(--vm-surface)] bg-[var(--vm-subtle)] text-[var(--vm-text-muted)] flex items-center justify-center text-[12px] font-semibold tabular-nums shrink-0"
        >
          +{overflow}
        </motion.div>
      )}
    </div>
  );
}

/** #25 Instant desktop-only hover tooltip (gated via @media (hover: hover) and (pointer: fine)). */
export function InstantTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <span className="vm-tooltip-anchor relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="vm-tooltip-tip pointer-events-none hidden absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[12px] bg-[var(--vm-text)] text-[var(--vm-canvas)] text-[12px] font-medium px-2.5 py-1 z-50"
      >
        {label}
      </span>
    </span>
  );
}
