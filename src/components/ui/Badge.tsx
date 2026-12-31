import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import type { LabFlag } from '../../lib/types';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'info' | 'warning' | 'danger';

const BADGE_TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] border-[var(--vm-border)]',
  accent: 'bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)] border-[var(--vm-accent-border)]',
  success: 'bg-[var(--vm-emerald-bg)] text-[var(--vm-emerald-fg)] border-[var(--vm-emerald-border)]',
  info: 'bg-[var(--vm-sky-bg)] text-[var(--vm-sky-fg)] border-[var(--vm-sky-border)]',
  warning: 'bg-[var(--vm-amber-bg)] text-[var(--vm-amber-fg)] border-[var(--vm-amber-border)]',
  danger: 'bg-[var(--vm-rose-bg)] text-[var(--vm-rose-fg)] border-[var(--vm-rose-border)]',
};

export function Badge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-xs font-medium leading-tight whitespace-nowrap shrink-0 ${BADGE_TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function LabFlagIcon({ flag, className = 'w-3 h-3' }: { flag?: LabFlag | null; className?: string }) {
  if (flag === 'high') return <ArrowUp className={`${className} shrink-0`} strokeWidth={2.25} aria-hidden="true" />;
  if (flag === 'low') return <ArrowDown className={`${className} shrink-0`} strokeWidth={2.25} aria-hidden="true" />;
  if (flag === 'normal') return <Check className={`${className} shrink-0`} strokeWidth={2.25} aria-hidden="true" />;
  return null;
}

export function LabValuePill({
  test,
  value,
  unit,
  flag,
  showLabel = true,
  className = '',
}: {
  test: string;
  value: string;
  unit?: string | null;
  flag?: LabFlag | null;
  showLabel?: boolean;
  className?: string;
}) {
  const tone: BadgeTone =
    flag === 'high' ? 'danger' : flag === 'low' ? 'warning' : 'success';

  return (
    <Badge tone={tone} className={`tabular-nums px-2.5 py-1 ${className}`}>
      <span className="opacity-85 font-medium">{test}</span>
      <span className="font-semibold">
        {value}
        {unit ? ` ${unit}` : ''}
      </span>
      {flag && (
        <span className="inline-flex items-center gap-0.5 font-semibold">
          <LabFlagIcon flag={flag} />
          {showLabel && (
            <span className="sr-only sm:not-sr-only">
              {flag === 'high' ? 'High' : flag === 'low' ? 'Low' : 'Normal'}
            </span>
          )}
        </span>
      )}
    </Badge>
  );
}
