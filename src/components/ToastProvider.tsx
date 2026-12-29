import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'error';

export interface ToastInput {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
  replaceKey?: string;
}

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const clearTimer = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextIdRef.current++;
      const tone = input.tone ?? 'info';
      const duration = input.durationMs ?? (input.onAction ? 6000 : 3500);

      setItems((prev) => {
        const replaced = input.replaceKey
          ? prev.filter((item) => item.replaceKey === input.replaceKey)
          : [];
        for (const item of replaced) {
          clearTimer(item.id);
        }
        const filtered = input.replaceKey
          ? prev.filter((item) => item.replaceKey !== input.replaceKey)
          : prev;
        const combined = [...filtered, { ...input, id, tone }];
        const overflow = combined.slice(0, Math.max(0, combined.length - 2));
        for (const item of overflow) {
          clearTimer(item.id);
        }
        return combined.slice(-2);
      });

      const timer = setTimeout(() => {
        dismiss(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [clearTimer, dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed z-50 bottom-24 right-3 left-3 sm:left-auto sm:right-5 md:bottom-6 md:right-6 flex flex-col items-end gap-2.5 sm:w-[360px] sm:max-w-[calc(100vw-2.5rem)] print:hidden"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className="pointer-events-auto relative overflow-hidden w-full vm-toast rounded-2xl pl-4 pr-2.5 py-2.5 flex items-center gap-3 text-sm"
          >
            <span
              aria-hidden="true"
              className={`absolute inset-y-0 left-0 w-1 ${
                item.tone === 'error'
                  ? 'bg-rose-500'
                  : item.tone === 'success'
                    ? 'bg-emerald-500'
                    : 'bg-teal-600'
              }`}
            />
            <span
              aria-hidden="true"
              className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center ${
                item.tone === 'error'
                  ? 'bg-rose-50 text-rose-600'
                  : item.tone === 'success'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-teal-50 text-teal-700'
              }`}
            >
              {item.tone === 'error' ? (
                <AlertCircle className="w-4 h-4" />
              ) : item.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Info className="w-4 h-4" />
              )}
            </span>
            <span className="flex-1 min-w-0 font-medium text-slate-900 leading-snug">
              {item.message}
            </span>
            {item.actionLabel && item.onAction && (
              <button
                type="button"
                onClick={() => {
                  item.onAction?.();
                  dismiss(item.id);
                }}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer transition-colors"
              >
                {item.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="shrink-0 min-w-11 min-h-11 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue['toast'] {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx.toast;
}
