import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, X } from 'lucide-react';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';
import { SEMANTIC_GREEN_BTN_CLS, SEMANTIC_RED_BTN_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';

export function MealQrModal({ meal, onClose }) {
  const [copied, setCopied] = useState(false);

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
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="meal-qr-title"
      maxWidth="max-w-sm"
      backdropClassName="bg-stone-950/60"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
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
              onClick={requestClose}
              aria-label="Close meal QR modal"
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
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
            className={`mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
          >
            {copied ? (
              <>
                <Check className="pw-badge-pop h-4 w-4 text-emerald-600" aria-hidden="true" />
                Token copied
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copy token for manual entry
              </>
            )}
          </button>
        </>
      )}
    </ModalShell>
  );
}
