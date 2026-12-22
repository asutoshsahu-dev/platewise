import { useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { formatIstTime, formatMealType, formatRupeesFromPaise, formatShortDate } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSelect,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

export function GuestPassModal({ meals, balancePaise, onClose, onSubmit }) {
  const openMeals = meals.filter((m) => !m.is_locked);
  const [mealId, setMealId] = useState(openMeals[0]?.id ?? '');
  const [guestName, setGuestName] = useState('');
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedMeal = openMeals.find((m) => String(m.id) === String(mealId));
  const totalCostPaise = selectedMeal ? selectedMeal.guest_price_paise * qty : 0;
  const cannotAfford = selectedMeal ? balancePaise < totalCostPaise : false;

  const handleSubmit = async (event, requestClose) => {
    event.preventDefault();
    setError('');
    if (!selectedMeal) {
      setError('Please select an upcoming meal before its cutoff.');
      return;
    }
    if (!guestName.trim()) {
      setError('Please enter your guest name.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(selectedMeal.id, guestName.trim(), qty);
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not issue guest pass.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="issue-guest-pass-title"
      maxWidth="max-w-md"
      backdropClassName="bg-stone-950/60"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="issue-guest-pass-title"
                className="pw-heading text-lg font-bold text-stone-900"
              >
                Issue Guest Pass
              </h2>
              <p className="mt-0.5 text-sm text-stone-600">
                Available balance:{' '}
                <span className="font-semibold tabular-nums text-stone-900">
                  {formatRupeesFromPaise(balancePaise)}
                </span>
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close guest pass dialog"
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {openMeals.length === 0 ? (
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              No upcoming meals are currently open before cutoff.
            </p>
          ) : (
            <form onSubmit={(e) => handleSubmit(e, requestClose)} className="mt-4 space-y-4">
              <div>
                <label htmlFor="guest-meal" className="block text-sm font-medium text-stone-700">
                  Select Meal
                </label>
                <GlassSelect
                  id="guest-meal"
                  ariaLabel="Select meal for guest pass"
                  value={mealId}
                  onChange={setMealId}
                  options={openMeals.map((m) => ({
                    value: String(m.id),
                    label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)} (${formatRupeesFromPaise(m.guest_price_paise)})`,
                  }))}
                  className="mt-1.5"
                />
              </div>

              <div>
                <label htmlFor="guest-name" className="block text-sm font-medium text-stone-700">
                  Guest Name
                </label>
                <input
                  id="guest-name"
                  type="text"
                  required
                  maxLength={100}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="e.g. Rohan Verma"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-semibold text-stone-800">Number of Passes</p>
                  <p className="text-[11px] text-stone-500">1 to 3 guests for this meal</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease guest pass quantity"
                    disabled={qty <= 1}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className={`inline-flex h-8 w-8 items-center justify-center disabled:opacity-40 ${GLASS_NEUTRAL_BTN_CLS}`}
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="min-w-[1.5rem] text-center text-sm font-bold tabular-nums text-stone-900">
                    {qty}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase guest pass quantity"
                    disabled={qty >= 3}
                    onClick={() => setQty((q) => Math.min(3, q + 1))}
                    className={`inline-flex h-8 w-8 items-center justify-center disabled:opacity-40 ${GLASS_NEUTRAL_BTN_CLS}`}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {selectedMeal && (
                <p className="text-[11px] leading-relaxed text-stone-500">
                  Full refund if cancelled before cutoff ({formatIstTime(selectedMeal.cutoff_at)} IST).
                </p>
              )}

              {cannotAfford && (
                <p
                  role="alert"
                  className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                >
                  Insufficient credits for {qty} {qty === 1 ? 'pass' : 'passes'} (
                  {formatRupeesFromPaise(totalCostPaise)} required). Add balance or skip an upcoming
                  meal first.
                </p>
              )}

              {error && (
                <p
                  role="alert"
                  className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                >
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[42px] px-4 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || cannotAfford}
                  className={`min-h-[42px] px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {submitting
                    ? 'Issuing...'
                    : `Create ${qty === 1 ? 'Pass' : `${qty} Passes`} (${formatRupeesFromPaise(totalCostPaise)})`}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </ModalShell>
  );
}
