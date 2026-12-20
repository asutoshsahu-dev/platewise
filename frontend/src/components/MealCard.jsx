import { useState } from 'react';
import { Clock, Coffee, HeartPulse, Lock, Moon, QrCode, Send, Sun, Sunrise } from 'lucide-react';
import {
  SKIP_REASON_LABELS,
  SKIP_REASON_OPTIONS,
  formatCountdown,
  formatIstTime,
  formatMealType,
  formatRupeesWhole,
  formatTimeWindow,
} from '../format';
import { DayTagBadge } from './StatusPill';

export function MealSlotBadge({ mealType }) {
  const styles = {
    breakfast: { Icon: Sunrise, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    lunch: { Icon: Sun, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    snacks: { Icon: Coffee, cls: 'bg-stone-100 text-stone-800 border-stone-200' },
    dinner: { Icon: Moon, cls: 'bg-stone-900 text-white border-stone-900' },
  };
  const { Icon, cls } = styles[mealType] || styles.lunch;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wider ${cls}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {formatMealType(mealType)}
    </span>
  );
}

export function MealCard({
  meal,
  nowMs,
  isUpdating,
  onToggle,
  onShowQr,
  onTransfer,
  onCancelTransfer,
}) {
  const countdown = formatCountdown(meal.cutoff_at, nowMs);
  const locked = meal.is_locked || countdown.isLocked;
  const isEating = meal.status === 'eating';
  const [showSkipForm, setShowSkipForm] = useState(false);
  const [reason, setReason] = useState(meal.skip_reason || 'going_home');
  const [note, setNote] = useState(meal.skip_note || '');

  const handleConfirmSkip = (event) => {
    event.preventDefault();
    onToggle(meal.id, 'skipped', reason, note.trim() || null);
    setShowSkipForm(false);
  };

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-xs transition-colors ${
        isEating ? 'border-stone-200' : 'border-rose-200 bg-rose-50/20'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <MealSlotBadge mealType={meal.meal_type} />
            <DayTagBadge tag={meal.day_tag} />
          </div>
          <h3 className="mt-2 text-base font-bold text-stone-900">
            {formatMealType(meal.meal_type)}{' '}
            <span className="font-medium text-stone-500">
              · {formatTimeWindow(meal.starts_at, meal.ends_at)}
            </span>
          </h3>
          {meal.dietary_options && (
            <p className="mt-0.5 text-xs font-medium text-emerald-700">
              Options: {meal.dietary_options}
            </p>
          )}
        </div>

        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-emerald-700">
          Skip to earn {formatRupeesWhole(meal.credit_value_paise)}
        </span>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-stone-600">{meal.menu_items}</p>
      <p className="mt-1.5 text-xs text-stone-500">
        Opt-out cutoff:{' '}
        <span className="font-medium tabular-nums text-stone-700">
          {formatIstTime(meal.cutoff_at)} IST
        </span>
        {meal.meal_type === 'breakfast' ? ' (previous night)' : ''}
      </p>

      {!isEating && meal.skip_reason && !showSkipForm && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-2 text-xs text-rose-800">
          <span className="font-semibold">
            Reason: {SKIP_REASON_LABELS[meal.skip_reason] || meal.skip_reason}
          </span>
          {meal.skip_note && <span>— {meal.skip_note}</span>}
          {!locked && (
            <button
              type="button"
              onClick={() => {
                setReason(meal.skip_reason || 'going_home');
                setNote(meal.skip_note || '');
                setShowSkipForm(true);
              }}
              className="ml-auto font-semibold underline hover:text-rose-900"
            >
              Update reason
            </button>
          )}
        </div>
      )}

      {showSkipForm && !locked && (
        <form
          onSubmit={handleConfirmSkip}
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50/40 p-3.5"
        >
          <p className="text-xs font-semibold text-stone-800">Why are you skipping this meal?</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SKIP_REASON_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={reason === opt.value}
                onClick={() => setReason(opt.value)}
                className={`min-h-[36px] rounded-full border px-3 text-xs font-medium transition-colors ${
                  reason === opt.value
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {reason === 'unwell_sick' && (
            <p className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
              <HeartPulse className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                The mess manager will be alerted for a wellbeing check. You can request light
                sick-care food or an infirmary referral in{' '}
                <strong>Complaints → Missed Meal &amp; Care</strong>.
              </span>
            </p>
          )}

          <input
            aria-label="Optional skip note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional short note (e.g. fever since morning, train at 7 PM)"
            className="mt-2.5 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
          />

          <div className="mt-2.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSkipForm(false)}
              className="min-h-[40px] rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUpdating}
              className="min-h-[40px] rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {isUpdating ? 'Saving...' : 'Confirm Skip'}
            </button>
          </div>
        </form>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
        <div className="flex flex-wrap items-center gap-2">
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

          {locked && isEating && !meal.has_checked_in && !meal.is_ended && !meal.active_transfer_code && onTransfer && (
            <button
              type="button"
              onClick={() => onTransfer(meal)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Transfer My Meal
            </button>
          )}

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
              onClick={() => {
                setShowSkipForm(false);
                if (!isEating) onToggle(meal.id, 'eating', null, null);
              }}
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
              onClick={() => {
                if (isEating) {
                  setReason(meal.skip_reason || 'going_home');
                  setNote(meal.skip_note || '');
                  setShowSkipForm(true);
                }
              }}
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

      {meal.active_transfer_code && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
          <span>
            Passed to <strong>{meal.active_transfer_to_name || 'a friend'}</strong> (
            <span className="font-mono font-semibold">{meal.active_transfer_code}</span> ·{' '}
            {meal.active_transfer_status === 'used' ? 'Scanned' : 'Active'})
          </span>
          {meal.active_transfer_status === 'active' && !meal.is_ended && onCancelTransfer && (
            <button
              type="button"
              onClick={() => onCancelTransfer(meal.active_transfer_id)}
              className="font-semibold text-rose-700 underline hover:text-rose-900"
            >
              Cancel transfer
            </button>
          )}
        </div>
      )}
    </article>
  );
}
