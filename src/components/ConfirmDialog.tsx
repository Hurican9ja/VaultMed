import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle } from 'lucide-react';
import { MODAL_POP, TRANSITION_FAST } from '../lib/motion';
import { useModalHistory } from '../lib/useAppBack';
import { useFocusTrap } from '../lib/useFocusTrap';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const actionBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const close = useCallback((result: boolean) => {
    setOptions(null);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(result);
    requestAnimationFrame(() => {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    });
  }, []);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      if (document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      resolverRef.current = resolve;
      setOptions(opts);
    });
  }, []);

  useEffect(() => {
    if (!options) return;
    // Safety: default focus to Cancel on destructive confirmations so Enter never deletes accidentally
    if (options.destructive) {
      cancelBtnRef.current?.focus();
    } else {
      actionBtnRef.current?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [options, close]);

  useModalHistory(Boolean(options), () => close(false));
  useFocusTrap(Boolean(options), dialogRef);

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <AnimatePresence>
        {options && (
          <motion.div
            key="vm-confirm-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={TRANSITION_FAST}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[3px]"
            onClick={() => close(false)}
            role="presentation"
          >
            <motion.div
              ref={dialogRef}
              key="vm-confirm-panel"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="vm-confirm-title"
              aria-describedby="vm-confirm-desc"
              {...MODAL_POP}
              className="w-full max-w-sm rounded-3xl bg-[var(--vm-surface-elevated)] border border-[var(--vm-border)] vm-float-shadow p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                {options.destructive && (
                  <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}
                <div className="space-y-1 min-w-0">
                  <h2 id="vm-confirm-title" className="text-base font-semibold text-slate-900">
                    {options.title}
                  </h2>
                  <p id="vm-confirm-desc" className="text-sm text-slate-600 leading-relaxed">
                    {options.message}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  ref={cancelBtnRef}
                  type="button"
                  onClick={() => close(false)}
                  className="min-h-11 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer transition-colors"
                >
                  {options.cancelLabel ?? 'Cancel'}
                </button>
                <button
                  ref={actionBtnRef}
                  type="button"
                  onClick={() => close(true)}
                  className={`min-h-11 px-4 rounded-xl text-white text-sm font-semibold cursor-pointer transition-colors ${
                    options.destructive
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  {options.confirmLabel ?? 'Confirm'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider');
  return ctx.confirm;
}
