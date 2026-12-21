import { QRCodeSVG } from 'qrcode.react';
import { X } from 'lucide-react';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';
import { SEMANTIC_RED_BTN_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';
import { PassCodeBadge } from './PassCodeBadge';

export function MealQrModal({ meal, user, onClose }) {
  if (!meal) return null;
  const qrValue = meal.pass_code || meal.qr_token;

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
            {user && (
              <div className="mb-4 flex w-full items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-white px-3 py-2 text-left">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-stone-900">{user.name}</p>
                  <p className="text-[11px] text-stone-500">Hostel Mess Pass</p>
                </div>
                <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                  {user.student_id || `ID-${user.id}`}
                </span>
              </div>
            )}
            <div className="rounded-xl bg-white p-2 shadow-xs">
              <QRCodeSVG
                value={qrValue}
                size={212}
                level="M"
                includeMargin
                bgColor="#ffffff"
                fgColor="#1c1917"
              />
            </div>

            {meal.pass_code && (
              <PassCodeBadge
                code={meal.pass_code}
                label="Pass Number (if QR won't scan)"
                hint="Read this code to the counter staff if your screen has glare."
                className="mt-4"
              />
            )}

            <p className="mt-3 text-center text-sm font-medium text-stone-900">
              Status:{' '}
              <span className={meal.status === 'skipped' ? 'text-rose-700' : 'text-emerald-700'}>
                {meal.status === 'skipped' ? 'Opted Out (Blocked)' : 'Confirmed Eating'}
              </span>
            </p>
            <p className="mt-1 text-center text-xs text-stone-600">
              Show this QR or pass number at the mess counter.
            </p>
          </div>
        </>
      )}
    </ModalShell>
  );
}
