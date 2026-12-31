import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XOctagon } from 'lucide-react';

const ToastContext = createContext(null);
const EXIT_MS = 190;
const DEFAULT_DURATION_MS = 3800;

function ToastItem({ toast, onDismiss }) {
  const [paused, setPaused] = useState(false);

  const toneMeta = {
    emerald: {
      Icon: CheckCircle2,
      iconCls: 'text-emerald-600',
      barCls: 'bg-emerald-500/80',
      accentCls: 'border-l-emerald-500',
    },
    rose: {
      Icon: XOctagon,
      iconCls: 'text-rose-600',
      barCls: 'bg-rose-500/80',
      accentCls: 'border-l-rose-500',
    },
    amber: {
      Icon: AlertTriangle,
      iconCls: 'text-amber-600',
      barCls: 'bg-amber-500/80',
      accentCls: 'border-l-amber-500',
    },
    stone: {
      Icon: Info,
      iconCls: 'text-stone-600',
      barCls: 'bg-stone-500/70',
      accentCls: 'border-l-stone-500',
    },
  };
  const { Icon, iconCls, barCls, accentCls } = toneMeta[toast.tone] || toneMeta.stone;

  return (
    <div
      role={toast.tone === 'rose' ? 'alert' : 'status'}
      aria-live={toast.tone === 'rose' ? 'assertive' : 'polite'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto relative overflow-hidden rounded-2xl border border-stone-200/90 border-l-4 ${accentCls} bg-white/95 shadow-lg backdrop-blur-xl ${
        toast.closing ? 'pw-toast-out' : 'pw-toast-in'
      }`}
    >
      <div className="flex items-start gap-2.5 px-3.5 py-3 pr-2">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconCls}`} aria-hidden="true" />
        <p className="min-w-0 flex-1 text-xs font-medium leading-relaxed text-stone-800 sm:text-[13px]">
          {toast.text}
        </p>
        {toast.action?.label && typeof toast.action.onClick === 'function' && (
          <button
            type="button"
            onClick={() => {
              const fn = toast.action.onClick;
              onDismiss(toast.id);
              fn();
            }}
            className="pw-press shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            {toast.action.label}
          </button>
        )}
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          className="pw-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-800"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="h-0.5 w-full bg-stone-100">
        <div
          aria-hidden="true"
          className={`pw-toast-progress h-full w-full ${barCls}`}
          style={{
            animationDuration: `${toast.duration}ms`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
          onAnimationEnd={() => {
            if (!toast.closing) onDismiss(toast.id);
          }}
        />
      </div>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    setToasts((prev) =>
      prev.map((t) => (t.id === id && !t.closing ? { ...t, closing: true } : t)),
    );
    if (timersRef.current.has(id)) return;
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      timersRef.current.delete(id);
    }, EXIT_MS);
    timersRef.current.set(id, timer);
  }, []);

  const showToast = useCallback(
    ({ tone = 'stone', text, duration = DEFAULT_DURATION_MS, action = null }) => {
      const message = String(text || '').trim();
      if (!message) return;
      const id = ++idRef.current;
      setToasts((prev) => {
        const next = prev.filter((t) => t.text !== message || t.closing).slice(-2);
        return [...next, { id, tone, text: message, duration, action, closing: false }];
      });
    },
    [],
  );

  const value = useMemo(
    () => ({ showToast, dismissToast }),
    [showToast, dismissToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-label="Notifications"
        className="pointer-events-none fixed right-3 top-16 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-2.5 sm:right-4 sm:top-20"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}
