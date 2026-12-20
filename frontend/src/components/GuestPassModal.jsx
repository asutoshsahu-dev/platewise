import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { formatMealType, formatRupeesFromPaise, formatShortDate } from '../format';

export function GuestPassModal({ meals, balancePaise, onClose, onSubmit }) {
  const closeBtnRef = useRef(null);
  const openMeals = meals.filter((m) => !m.is_locked);
  const [mealId, setMealId] = useState(openMeals[0]?.id ?? '');
  const [guestName, setGuestName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selectedMeal = openMeals.find((m) => String(m.id) === String(mealId));
  const cannotAfford = selectedMeal ? balancePaise < selectedMeal.guest_price_paise : false;

  const handleSubmit = async (event) => {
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
      onClose();
    } catch (err) {
      setError(err.message || 'Could not issue guest pass.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="issue-guest-pass-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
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
            onClick={onClose}
            aria-label="Close guest pass dialog"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {openMeals.length === 0 ? (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            No upcoming meals are currently open before cutoff.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label htmlFor="guest-meal" className="block text-sm font-medium text-stone-700">
                Select Meal
              </label>
              <select
                id="guest-meal"
                value={mealId}
                onChange={(e) => setMealId(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
              >
                {openMeals.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatShortDate(m.meal_date)} · {formatMealType(m.meal_type)} (
                    {formatRupeesFromPaise(m.guest_price_paise)})
                  </option>
                ))}
              </select>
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

            {cannotAfford && (
              <p
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                Insufficient credits for this pass (
                {formatRupeesFromPaise(selectedMeal.guest_price_paise)} required). Skip an upcoming
                meal first to earn rebate credits.
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-stone-200 px-4 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || cannotAfford}
                className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? 'Issuing...'
                  : `Create Pass (${formatRupeesFromPaise(selectedMeal?.guest_price_paise || 0)})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
