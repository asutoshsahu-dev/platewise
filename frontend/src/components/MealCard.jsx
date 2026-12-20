import { Clock, Lock, QrCode } from 'lucide-react';
import {
  formatCountdown,
  formatMealType,
  formatRupeesWhole,
  formatShortDate,
  formatTimeWindow,
} from '../format';
import { DayTagBadge } from './StatusPill';

export function MealCard({ meal, nowMs, isUpdating, onToggle, onShowQr }) {
  const countdown = formatCountdown(meal.cutoff_at, nowMs);
  const locked = meal.is_locked || countdown.isLocked;
  const isEating = meal.status === 'eating';

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-xs transition-colors ${
        isEating ? 'border-stone-200' : 'border-rose-200 bg-rose-50/20'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">
              {formatMealType(meal.meal_type)} · {formatTimeWindow(meal.starts_at, meal.ends_at)}
            </h3>
            <DayTagBadge tag={meal.day_tag} />
          </div>
          <p className="mt-0.5 text-xs font-medium text-stone-500">
            {formatShortDate(meal.meal_date)}
          </p>
        </div>

        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-emerald-700">
          Skip to earn {formatRupeesWhole(meal.credit_value_paise)}
        </span>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-stone-600">{meal.menu_items}</p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
        <div className="flex items-center gap-2">
          {locked ? (
            <span
              className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-400"
              title="Cutoff passed"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Cutoff passed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider tabular-nums text-amber-600">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {countdown.label}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onShowQr(meal)}
            aria-label={`Show QR code for ${formatMealType(meal.meal_type)}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white px-3 text-stone-700 transition-colors hover:bg-stone-50"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
          </button>

          <div
            role="group"
            aria-label={`Meal status for ${formatMealType(meal.meal_type)}`}
            title={locked ? 'Cutoff passed' : undefined}
            className={`inline-flex rounded-xl border border-stone-200 bg-stone-50 p-1 ${
              locked ? 'cursor-not-allowed opacity-60' : ''
            }`}
          >
            <button
              type="button"
              disabled={locked || isUpdating}
              aria-pressed={isEating}
              onClick={() => !isEating && onToggle(meal.id, 'eating')}
              className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold transition-colors ${
                isEating
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              } ${locked || isUpdating ? 'cursor-not-allowed' : ''}`}
            >
              Eating
            </button>
            <button
              type="button"
              disabled={locked || isUpdating}
              aria-pressed={!isEating}
              onClick={() => isEating && onToggle(meal.id, 'skipped')}
              className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold transition-colors ${
                !isEating
                  ? 'border border-rose-200 bg-rose-50 text-rose-700'
                  : 'text-stone-600 hover:text-stone-900'
              } ${locked || isUpdating ? 'cursor-not-allowed' : ''}`}
            >
              Skipping
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
