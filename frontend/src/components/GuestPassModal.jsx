import { useState } from 'react';
import { X } from 'lucide-react';
import { formatMealType, formatRupeesFromPaise, formatShortDate } from '../format';
import { GlassSelect, SEMANTIC_GREEN_SUBMIT_CLS, SEMANTIC_RED_BTN_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';

export function GuestPassModal({ meals, balancePaise, onClose, onSubmit }) {
  const openMeals = meals.filter((m) => !m.is_locked);
  const [mealId, setMealId] = useState(openMeals[0]?.id ?? '');
  const [guestName, setGuestName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedMeal = openMeals.find((m) => String(m.id) === String(mealId));
  const cannotAfford = selectedMeal ? balancePaise < selectedMeal.guest_price_paise : false;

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
      await onSubmit(selectedMeal.id, guestName.trim());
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
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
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
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 transition-colors duration-150 hover:border-stone-300"
                />
              </div>

              {cannotAfford && (
                <p
                  role="alert"
                  className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                >
                  Insufficient credits for this pass (
                  {formatRupeesFromPaise(selectedMeal.guest_price_paise)} required). Skip an upcoming
                  meal first to earn rebate credits.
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
                  className={`min-h-[42px] px-4 text-sm font-semibold ${SEMANTIC_RED_BTN_CLS}`}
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
                    : `Create Pass (${formatRupeesFromPaise(selectedMeal?.guest_price_paise || 0)})`}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </ModalShell>
  );
}
