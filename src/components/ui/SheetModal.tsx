import { useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MODAL_POP, SHEET_SLIDE_UP, TRANSITION_FAST } from '../../lib/motion';
import { useModalHistory } from '../../lib/useAppBack';
import { useFocusTrap } from '../../lib/useFocusTrap';

export function SheetModal({
  open,
  onClose,
  ariaLabel,
  variant = 'modal',
  maxWidthClass = 'max-w-md',
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  variant?: 'modal' | 'sheet';
  maxWidthClass?: string;
  className?: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useModalHistory(open, () => onCloseRef.current());
  useFocusTrap(open, panelRef);

  useEffect(() => {
    if (!open) return;
    if (document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      requestAnimationFrame(() => {
        previousFocusRef.current?.focus();
        previousFocusRef.current = null;
      });
    };
  }, [open]);

  const panelMotion = variant === 'sheet' ? SHEET_SLIDE_UP : MODAL_POP;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="vm-sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITION_FAST}
          onClick={onClose}
          role="presentation"
          className={`fixed inset-0 z-50 flex justify-center bg-slate-950/50 backdrop-blur-[3px] p-3 print:hidden ${
            variant === 'sheet' ? 'items-end md:items-center' : 'items-center p-4'
          }`}
        >
          <motion.div
            ref={panelRef}
            key="vm-sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            {...panelMotion}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface-elevated)] shadow-2xl ${
              variant === 'sheet' ? 'p-4 pb-safe' : 'p-5'
            } ${className}`}
          >
            {variant === 'sheet' && (
              <div
                aria-hidden="true"
                className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--vm-border-strong)] md:hidden"
              />
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
