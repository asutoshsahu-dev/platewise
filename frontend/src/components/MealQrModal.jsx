import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, X } from 'lucide-react';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';

export function MealQrModal({ meal, onClose }) {
  const closeBtnRef = useRef(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!meal) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(meal.qr_token);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-qr-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-emerald-700">
              My Meal Token
            </p>
            <h2 id="meal-qr-title" className="pw-heading mt-0.5 text-xl font-bold text-stone-900">
              {formatMealType(meal.meal_type)}
            </h2>
            <p className="text-sm text-stone-600">
              {formatShortDate(meal.meal_date)} · {formatTimeWindow(meal.starts_at, meal.ends_at)}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close meal QR modal"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-2xl border border-stone-200 bg-stone-50 p-5">
          <div className="rounded-xl bg-white p-4 shadow-xs">
            <QRCodeSVG
              value={meal.qr_token}
              size={200}
              level="M"
              bgColor="#ffffff"
              fgColor="#1c1917"
            />
          </div>
          <p className="mt-4 text-center text-sm font-medium text-stone-900">
            Status:{' '}
            <span className={meal.status === 'skipped' ? 'text-rose-700' : 'text-emerald-700'}>
              {meal.status === 'skipped' ? 'Opted Out (Blocked)' : 'Confirmed Eating'}
            </span>
          </p>
          <p className="mt-1 text-center text-xs text-stone-600">
            Present this code at the mess counter scanner.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Token copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" aria-hidden="true" />
              Copy token for manual entry
            </>
          )}
        </button>
      </div>
    </div>
  );
}
