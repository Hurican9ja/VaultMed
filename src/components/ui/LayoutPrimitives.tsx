import type { ReactNode } from 'react';

export function PageHeader({
  title,
  subtitle,
  leading,
  actions,
  className = '',
}: {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="flex items-center gap-3 min-w-0">
        {leading}
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] text-balance leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-xs sm:text-sm text-[var(--vm-text-muted)] text-pretty mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center space-y-3 ${className}`}
    >
      <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--vm-subtle)] text-[var(--vm-text-muted)] flex items-center justify-center">
        {icon}
      </div>
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-[var(--vm-text)] text-balance">{title}</h2>
        {description && (
          <p className="text-sm text-[var(--vm-text-muted)] max-w-sm mx-auto text-pretty leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="pt-1 flex justify-center">{action}</div>}
    </div>
  );
}

export function Card({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 sm:p-5 ${className}`}
    >
      {children}
    </section>
  );
}
