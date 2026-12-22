import { AlertCircle, RefreshCw } from 'lucide-react';
import { GLASS_NEUTRAL_BTN_CLS } from './GlassControls';

export function InlineErrorBanner({ message, onRetry, retryLabel = 'Retry', className = '' }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 ${className}`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
        <span className="min-w-0 break-words font-medium">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
