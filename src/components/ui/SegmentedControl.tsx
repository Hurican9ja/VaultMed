import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { SPRING_SNAPPY } from '../../lib/motion';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  className = '',
  size = 'md',
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  layoutId: string;
  ariaLabel: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded-xl bg-[var(--vm-subtle)] p-1 gap-0.5 border border-[var(--vm-border)] overflow-x-auto no-scrollbar max-w-full ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-[10px] font-semibold cursor-pointer transition-colors duration-150 ${
              size === 'sm' ? 'min-h-9 px-3 text-xs' : 'min-h-10 px-3.5 text-sm'
            } ${
              active
                ? 'text-[var(--vm-accent-fg)]'
                : 'text-[var(--vm-text-muted)] hover:text-[var(--vm-text)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_SNAPPY}
                aria-hidden="true"
                className="absolute inset-0 rounded-[10px] bg-[var(--vm-surface)] border border-[var(--vm-border)] shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              <span>{opt.label}</span>
              {opt.count !== undefined && (
                <span className="tabular-nums opacity-75 font-medium">({opt.count})</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
