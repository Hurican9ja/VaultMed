import {
  createContext,
  useCallback,
  useContext,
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

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextIdRef.current++;
      const tone = input.tone ?? 'info';
      const duration = input.durationMs ?? (input.onAction ? 6000 : 3800);

      setItems((prev) => [...prev.slice(-2), { ...input, id, tone }]);

      const timer = setTimeout(() => {
        dismiss(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-20 md:bottom-6 z-50 flex flex-col items-center gap-2 px-4 print:hidden"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto max-w-md w-full rounded-2xl border shadow-lg px-4 py-3 flex items-center gap-2.5 text-sm ${
              item.tone === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : item.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {item.tone === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
            ) : item.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : (
              <Info className="w-4 h-4 shrink-0 text-teal-600" aria-hidden="true" />
            )}
            <span className="flex-1 min-w-0 leading-snug">{item.message}</span>
            {item.actionLabel && item.onAction && (
              <button
                type="button"
                onClick={() => {
                  item.onAction?.();
                  dismiss(item.id);
                }}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
              >
                {item.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="shrink-0 min-w-10 min-h-10 rounded-lg hover:bg-black/5 flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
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
