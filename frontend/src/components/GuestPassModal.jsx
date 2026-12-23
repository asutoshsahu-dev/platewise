import { useMemo, useState } from 'react';
import { CalendarDays, Minus, Plus, X } from 'lucide-react';
import {
  addDaysToDateStr,
  formatRupeesFromPaise,
  formatRupeesWhole,
  formatShortDate,
  getIstDateStr,
  isWeekendDateStr,
} from '../format';
import { GLASS_NEUTRAL_BTN_CLS, SEMANTIC_GREEN_SUBMIT_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';

const GUEST_SLOTS = [
  {
    key: 'breakfast',
    label: 'Breakfast',
    time: '7:30–9:30 am',
    ratePaise: 4500,
    skipCreditPaise: 3000,
    cutoffOffset: -1,
    cutoffHm: '22:00',
    endHm: '09:30',
    weekendEndHm: '10:00',
  },
  {
    key: 'lunch',
    label: 'Lunch',
    time: '12:30–2:30 pm',
    ratePaise: 6000,
    skipCreditPaise: 4500,
    cutoffOffset: 0,
    cutoffHm: '09:00',
    endHm: '14:30',
    weekendEndHm: '14:30',
  },
  {
    key: 'snacks',
    label: 'Evening Snacks',
    time: '5:00–6:00 pm',
    ratePaise: 3000,
    skipCreditPaise: 2000,
    cutoffOffset: 0,
    cutoffHm: '14:30',
    endHm: '18:00',
    weekendEndHm: '18:00',
  },
  {
    key: 'dinner',
    label: 'Dinner',
    time: '8:00–10:00 pm',
    ratePaise: 6000,
    skipCreditPaise: 4500,
    cutoffOffset: 0,
    cutoffHm: '16:30',
    endHm: '22:00',
    weekendEndHm: '22:00',
  },
];

function getCutoffMs(dateStr, slot) {
  const cutoffDate = addDaysToDateStr(dateStr, slot.cutoffOffset);
  return new Date(`${cutoffDate}T${slot.cutoffHm}:00+05:30`).getTime();
}

function getEndMs(dateStr, slot) {
  const endHm = isWeekendDateStr(dateStr) ? slot.weekendEndHm : slot.endHm;
  return new Date(`${dateStr}T${endHm}:00+05:30`).getTime();
}

function minOpenDateForSlot(slot, nowMs) {
  const todayStr = getIstDateStr(0, nowMs);
  if (nowMs < getCutoffMs(todayStr, slot) && nowMs < getEndMs(todayStr, slot)) {
    return todayStr;
  }
  const tomorrowStr = addDaysToDateStr(todayStr, 1);
  if (nowMs < getCutoffMs(tomorrowStr, slot)) {
    return tomorrowStr;
  }
  return addDaysToDateStr(todayStr, 2);
}

function formatExpiryIst(ms) {
  return `${new Date(ms).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

function formatCutoffIst(dateStr, slot) {
  const ms = getCutoffMs(dateStr, slot);
  return `${new Date(ms).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

export function GuestPassModal({ balancePaise, onClose, onSubmitRange }) {
  const nowMs = useMemo(() => Date.now(), []);
  const initialSlot = useMemo(() => {
    const todayStr = getIstDateStr(0, nowMs);
    return (
      GUEST_SLOTS.find((s) => nowMs < getCutoffMs(todayStr, s) && nowMs < getEndMs(todayStr, s)) ||
      GUEST_SLOTS[1]
    );
  }, [nowMs]);

  const [slotKey, setSlotKey] = useState(initialSlot.key);
  const initialMinDate = useMemo(
    () => minOpenDateForSlot(initialSlot, nowMs),
    [initialSlot, nowMs],
  );
  const [fromDate, setFromDate] = useState(initialMinDate);
  const [toDate, setToDate] = useState(initialMinDate);
  const [guestName, setGuestName] = useState('');
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedSlot = GUEST_SLOTS.find((s) => s.key === slotKey) || GUEST_SLOTS[1];
  const todayStr = getIstDateStr(0, nowMs);
  const minDate = minOpenDateForSlot(selectedSlot, nowMs);
  const todayEnded = nowMs >= getEndMs(todayStr, selectedSlot);
  const todayClosed = minDate > todayStr;
  const maxToDate = addDaysToDateStr(fromDate, 6);

  const handleSelectSlot = (nextKey) => {
    const slot = GUEST_SLOTS.find((s) => s.key === nextKey);
    if (!slot) return;
    setSlotKey(nextKey);
    const nextMin = minOpenDateForSlot(slot, Date.now());
    setFromDate((prev) => {
      const clamped = prev < nextMin ? nextMin : prev;
      setToDate((tPrev) => {
        if (tPrev < clamped) return clamped;
        const maxT = addDaysToDateStr(clamped, 6);
        return tPrev > maxT ? maxT : tPrev;
      });
      return clamped;
    });
    setError('');
  };

  const handleFromDateChange = (nextFrom) => {
    setFromDate(nextFrom);
    if (toDate < nextFrom) setToDate(nextFrom);
    const maxT = addDaysToDateStr(nextFrom, 6);
    if (toDate > maxT) setToDate(maxT);
    setError('');
  };

  const dayCount = useMemo(() => {
    if (!fromDate || !toDate || fromDate > toDate) return 0;
    const f = new Date(`${fromDate}T00:00:00Z`).getTime();
    const t = new Date(`${toDate}T00:00:00Z`).getTime();
    return Math.max(0, Math.round((t - f) / 86400000) + 1);
  }, [fromDate, toDate]);

  const invalidRange = dayCount < 1 || dayCount > 7;
  const totalCostPaise = invalidRange ? 0 : dayCount * selectedSlot.ratePaise * qty;
  const cannotAfford = !invalidRange && balancePaise < totalCostPaise;
  const expiryMs = !invalidRange ? getEndMs(toDate, selectedSlot) : null;

  const handleSubmit = async (event, requestClose) => {
    event.preventDefault();
    setError('');
    if (invalidRange) {
      setError('Pick a valid date range (1 to 7 days, From ≤ To).');
      return;
    }
    if (fromDate < minDate) {
      setError(`${selectedSlot.label} cutoff has passed for today. Choose ${formatShortDate(minDate)} or later.`);
      return;
    }
    if (!guestName.trim()) {
      setError('Please enter your guest name.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitRange({
        meal_type: selectedSlot.key,
        from_date: fromDate,
        to_date: toDate,
        guest_name: guestName.trim(),
        quantity: qty,
      });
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
      maxWidth="max-w-lg"
      backdropClassName="bg-stone-950/60"
      panelClassName="pw-scrollbar max-h-[92vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-xl"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="issue-guest-pass-title"
                className="pw-heading text-lg font-bold leading-tight text-stone-900"
              >
                Issue Guest Pass
              </h2>
              <p className="mt-0.5 text-xs text-stone-600">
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
              className="pw-press inline-flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => handleSubmit(e, requestClose)} className="mt-3.5 space-y-3">
            {/* Step 1: 4 Meal Slot Cards Only */}
            <div>
              <p className="text-xs font-semibold text-stone-800">Meal Slot</p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {GUEST_SLOTS.map((slot) => {
                  const active = slotKey === slot.key;
                  return (
                    <button
                      key={slot.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectSlot(slot.key)}
                      className={`pw-press rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-inset ring-emerald-400/50'
                          : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      <span className="block text-[13px] font-bold leading-snug">{slot.label}</span>
                      <span
                        className={`block text-[11px] font-medium tabular-nums ${
                          active ? 'text-emerald-800' : 'text-stone-500'
                        }`}
                      >
                        {slot.time} · {formatRupeesWhole(slot.ratePaise)}
                      </span>
                    </button>
                  );
                })}
              </div>
              {todayClosed && (
                <p className="mt-1.5 text-[11px] font-medium text-amber-800">
                  Today&apos;s {selectedSlot.label} {todayEnded ? 'has already ended' : 'cutoff has passed'} — moved to{' '}
                  {formatShortDate(minDate)}.
                </p>
              )}
            </div>

            {/* Step 2: Validity Date Range (From -> To) */}
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                <CalendarDays className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                Validity Dates (max 7 days)
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="guest-from-date" className="block text-[11px] font-medium text-stone-600">
                    From
                  </label>
                  <input
                    id="guest-from-date"
                    type="date"
                    required
                    min={minDate}
                    value={fromDate}
                    onChange={(e) => handleFromDateChange(e.target.value)}
                    className="mt-0.5 min-h-[38px] w-full rounded-xl border border-stone-200 bg-white px-2.5 text-sm tabular-nums text-stone-900"
                  />
                </div>
                <div>
                  <label htmlFor="guest-to-date" className="block text-[11px] font-medium text-stone-600">
                    To
                  </label>
                  <input
                    id="guest-to-date"
                    type="date"
                    required
                    min={fromDate}
                    max={maxToDate}
                    value={toDate}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setError('');
                    }}
                    className="mt-0.5 min-h-[38px] w-full rounded-xl border border-stone-200 bg-white px-2.5 text-sm tabular-nums text-stone-900"
                  />
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="guest-name" className="block text-xs font-semibold text-stone-800">
                Guest Name
              </label>
              <input
                id="guest-name"
                type="text"
                required
                maxLength={100}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={qty > 1 ? 'Primary guest name (e.g. Rohan Verma)' : 'e.g. Rohan Verma'}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
              <div>
                <p className="text-xs font-semibold text-stone-800">Guests per Day</p>
                <p className="text-[11px] text-stone-500">1 to 3 guest passes per day</p>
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

            {!invalidRange && expiryMs && (
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3 py-2.5 text-xs text-stone-700">
                <div className="flex items-center justify-between gap-2 font-semibold text-stone-900">
                  <span className="tabular-nums">
                    {dayCount} {dayCount === 1 ? 'day' : 'days'} ×{' '}
                    {formatRupeesWhole(selectedSlot.ratePaise)} × {qty}{' '}
                    {qty === 1 ? 'guest' : 'guests'}
                  </span>
                  <span className="text-sm font-bold tabular-nums text-emerald-800">
                    {formatRupeesWhole(totalCostPaise)}
                  </span>
                </div>
                <p className="mt-0.5 tabular-nums text-stone-600">
                  Valid until: <strong className="text-stone-800">{formatExpiryIst(expiryMs)}</strong>
                </p>
              </div>
            )}

            <p className="text-[11px] leading-snug text-stone-500">
              Cancel before{' '}
              <strong className="font-semibold text-stone-700">
                {formatCutoffIst(fromDate, selectedSlot)}
                {selectedSlot.cutoffOffset < 0 ? ' (prev night)' : ''}
              </strong>{' '}
              for full refund. Guest rate ({formatRupeesWhole(selectedSlot.ratePaise)}) differs from skip credit ({formatRupeesWhole(selectedSlot.skipCreditPaise)}).
            </p>

            {cannotAfford && (
              <p
                role="alert"
                className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                Insufficient balance ({formatRupeesWhole(totalCostPaise)} needed,{' '}
                {formatRupeesFromPaise(balancePaise)} available). Add balance first.
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={requestClose}
                className={`min-h-[40px] px-4 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || cannotAfford || invalidRange}
                className={`min-h-[40px] px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {submitting
                  ? 'Issuing...'
                  : `Create ${dayCount * qty === 1 ? 'Pass' : `${dayCount * qty} Passes`} (${formatRupeesWhole(totalCostPaise)})`}
              </button>
            </div>
          </form>
        </>
      )}
    </ModalShell>
  );
}
