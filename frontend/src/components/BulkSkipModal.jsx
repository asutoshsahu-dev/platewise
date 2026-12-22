import { useMemo, useState } from 'react';
import { ArrowRight, CalendarOff, HeartPulse, X } from 'lucide-react';
import { api } from '../api';
import {
  SKIP_REASON_OPTIONS,
  formatCompactDayLabel,
  formatMealType,
  formatRupeesFromPaise,
} from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSelect,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

export function BulkSkipModal({
  token,
  meals = [],
  nowMs,
  onCompleted,
  onNavigateRequests,
  onClose,
}) {
  const openMeals = useMemo(
    () =>
      meals
        .filter((m) => !m.is_locked && nowMs < new Date(m.cutoff_at).getTime() && !m.has_checked_in)
        .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)),
    [meals, nowMs],
  );

  const [startIdx, setStartIdx] = useState(0);
  const [endIdx, setEndIdx] = useState(() => Math.max(0, openMeals.length - 1));
  const [reason, setReason] = useState('going_home');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const safeStart = Math.min(startIdx, Math.max(0, openMeals.length - 1));
  const safeEnd = Math.max(safeStart, Math.min(endIdx, Math.max(0, openMeals.length - 1)));
  const rangeMeals = openMeals.slice(safeStart, safeEnd + 1);
  const newlySkippable = rangeMeals.filter((m) => m.status !== 'skipped');
  const totalCreditsPaise = newlySkippable.reduce(
    (sum, m) => sum + Number(m.credit_value_paise || 0),
    0,
  );
  const slotBreakdown = useMemo(() => {
    const counts = { breakfast: 0, lunch: 0, snacks: 0, dinner: 0 };
    for (const m of newlySkippable) {
      if (m.meal_type in counts) counts[m.meal_type] += 1;
    }
    const labels = [
      ['breakfast', 'Breakfast'],
      ['lunch', 'Lunch'],
      ['snacks', 'Snacks'],
      ['dinner', 'Dinner'],
    ];
    return labels
      .filter(([key]) => counts[key] > 0)
      .map(([key, label]) => `${counts[key]} ${label}`)
      .join(' · ');
  }, [newlySkippable]);

  const options = openMeals.map((m, idx) => ({
    value: String(idx),
    label: `${formatCompactDayLabel(m.meal_date, nowMs)} · ${formatMealType(m.meal_type)}${
      m.status === 'skipped' ? ' (Already skipped)' : ''
    }`,
  }));

  const handleConfirm = async (event) => {
    event.preventDefault();
    setError('');
    if (newlySkippable.length === 0) {
      setError('All meals in this range are already skipped.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.bulkSkipMeals(
        token,
        newlySkippable.map((m) => m.id),
        reason,
        note.trim() || null,
      );
      onCompleted?.(res);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Bulk skip failed. Some cutoffs may have passed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="bulk-skip-title"
      maxWidth="max-w-lg"
      panelClassName="max-h-[90vh] overflow-y-auto rounded-3xl border border-stone-200/80 bg-white/95 p-5 shadow-xl backdrop-blur-xl sm:p-6"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/12 text-amber-800">
                <CalendarOff className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="bulk-skip-title" className="pw-heading text-lg font-bold text-stone-900">
                  Bulk Skip Meals
                </h2>
                <p className="text-xs text-stone-600">
                  Going home or travelling? Skip a range of open meals in one tap.
                </p>
              </div>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close bulk skip modal"
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {openMeals.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-stone-200 bg-stone-50 p-6 text-center text-sm text-stone-600">
              No open meals left before cutoff right now.
            </div>
          ) : (
            <form onSubmit={handleConfirm} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="bulk-start" className="block text-xs font-semibold text-stone-700">
                    From Meal
                  </label>
                  <GlassSelect
                    id="bulk-start"
                    ariaLabel="Start meal"
                    value={String(safeStart)}
                    onChange={(val) => {
                      const next = Number(val);
                      setStartIdx(next);
                      if (endIdx < next) setEndIdx(next);
                    }}
                    options={options}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <label htmlFor="bulk-end" className="block text-xs font-semibold text-stone-700">
                    To Meal
                  </label>
                  <GlassSelect
                    id="bulk-end"
                    ariaLabel="End meal"
                    value={String(safeEnd)}
                    onChange={(val) => setEndIdx(Math.max(safeStart, Number(val)))}
                    options={options.slice(safeStart).map((o, i) => ({
                      ...o,
                      value: String(safeStart + i),
                    }))}
                    className="mt-1.5"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-stone-700">Reason</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {SKIP_REASON_OPTIONS.map((opt) => {
                    const selected = reason === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setReason(opt.value)}
                        className={`pw-press min-h-[34px] rounded-full border px-3 text-xs font-semibold ${
                          selected
                            ? 'border-amber-500/35 bg-amber-500/15 text-amber-900'
                            : 'border-stone-200/80 bg-stone-50 text-stone-600 hover:bg-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {(reason === 'unwell_sick' || reason === 'fasting') && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.09] px-3 py-2 text-xs text-amber-900">
                    <span className="flex items-center gap-1.5 font-medium">
                      <HeartPulse className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                      Need a sick/fasting plate instead?
                    </span>
                    {onNavigateRequests && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose?.();
                          onNavigateRequests();
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-amber-950 underline underline-offset-2 hover:text-emerald-800"
                      >
                        Request one
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="bulk-note" className="block text-xs font-semibold text-stone-700">
                  Note (optional)
                </label>
                <input
                  id="bulk-note"
                  type="text"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Going home for the weekend"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
                />
              </div>

              {/* Live preview card */}
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.08] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                      Preview
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-stone-900">
                      {newlySkippable.length}{' '}
                      {newlySkippable.length === 1 ? 'meal' : 'meals'} will be skipped
                    </p>
                    {slotBreakdown && (
                      <p className="mt-0.5 text-[11px] font-medium tabular-nums text-emerald-900/80">
                        {slotBreakdown}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium text-emerald-800">Total Credit Earned</p>
                    <p className="pw-heading text-xl font-extrabold tabular-nums text-emerald-800">
                      {formatRupeesFromPaise(totalCreditsPaise, { showSign: true })}
                    </p>
                  </div>
                </div>
                {rangeMeals.length > newlySkippable.length && (
                  <p className="mt-1.5 text-[11px] text-stone-600">
                    {rangeMeals.length - newlySkippable.length} meal(s) in this range already skipped (no double credit).
                  </p>
                )}
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[42px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || newlySkippable.length === 0}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {submitting
                    ? 'Skipping...'
                    : `Skip ${newlySkippable.length} & Earn ${formatRupeesFromPaise(totalCreditsPaise)}`}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </ModalShell>
  );
}
