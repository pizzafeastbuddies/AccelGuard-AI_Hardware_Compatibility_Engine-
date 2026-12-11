import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { classNames } from '../lib/utils';

type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  title: string;
  message?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  push: (toast: { title: string; message?: string; tone?: ToastTone }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toneStyles: Record<ToastTone, string> = {
  info: 'border-accent-blue/30 bg-base-850 text-ink-100',
  success: 'border-emerald-500/30 bg-base-850 text-ink-100',
  warning: 'border-amber-500/30 bg-base-850 text-ink-100',
  error: 'border-red-500/30 bg-base-850 text-ink-100',
};

const toneIcons: Record<ToastTone, ReactNode> = {
  info: <Info className="h-4 w-4 text-accent-blue" />,
  success: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
  warning: <AlertTriangle className="h-4 w-4 text-amber-400" />,
  error: <XCircle className="h-4 w-4 text-red-400" />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    ({ title, message, tone = 'info' }: { title: string; message?: string; tone?: ToastTone }) => {
      const id = Date.now() + Math.random();
      setToasts((current) => [...current.slice(-3), { id, title, message, tone }]);
      window.setTimeout(() => remove(id), 5200);
    },
    [remove],
  );

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={classNames(
              'pointer-events-auto animate-fade-in rounded-lg border px-3.5 py-3 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.9)]',
              toneStyles[toast.tone],
            )}
          >
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5">{toneIcons[toast.tone]}</div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold">{toast.title}</p>
                {toast.message ? <p className="mt-0.5 text-2xs leading-relaxed text-ink-400">{toast.message}</p> : null}
              </div>
              <button
                type="button"
                onClick={() => remove(toast.id)}
                className="rounded p-0.5 text-ink-500 hover:bg-base-800 hover:text-ink-200"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
