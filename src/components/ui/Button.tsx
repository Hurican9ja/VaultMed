import { forwardRef, type ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] border border-transparent shadow-xs',
  secondary:
    'bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] border border-[var(--vm-border)] hover:border-[var(--vm-border-strong)]',
  soft:
    'bg-[var(--vm-accent-soft)] hover:bg-[var(--vm-accent-soft-hover)] text-[var(--vm-accent-fg)] border border-[var(--vm-accent-border)]',
  ghost:
    'bg-transparent hover:bg-[var(--vm-subtle)] text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] border border-transparent',
  danger:
    'bg-[var(--vm-surface)] hover:bg-[var(--vm-rose-bg)] text-[var(--vm-rose-fg)] border border-[var(--vm-rose-border)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-3 text-xs gap-1.5 rounded-xl',
  md: 'min-h-11 px-4 text-sm gap-2 rounded-xl',
  icon: 'min-h-11 min-w-11 p-0 rounded-xl',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', type = 'button', className = '', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center font-semibold whitespace-nowrap shrink-0 cursor-pointer select-none transition-[background-color,border-color,color,transform] duration-[140ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  );
});
