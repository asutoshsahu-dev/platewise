import { useLayoutEffect, useRef, useState } from 'react';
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
import { Collapsible } from './Collapsible';
import {
  GLASS_CONTAINER_CLS,
  SEMANTIC_EXPIRED_BTN_CLS,
  SEMANTIC_EXPIRED_CLS,
  SEMANTIC_EXPIRED_CONTAINER_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { DayTagBadge } from './StatusPill';

export function MealSlotBadge({ mealType, muted = false, compact = false }) {
  const styles = {
    breakfast: {
      Icon: Sunrise,
      hoverCls:
        'group-hover:border-amber-500/30 group-hover:bg-amber-500/12 group-hover:text-amber-800 hover:border-amber-500/30 hover:bg-amber-500/12 hover:text-amber-800',
    },
    lunch: {
      Icon: Sun,
      hoverCls:
        'group-hover:border-emerald-500/30 group-hover:bg-emerald-500/12 group-hover:text-emerald-800 hover:border-emerald-500/30 hover:bg-emerald-500/12 hover:text-emerald-800',
    },
    snacks: {
      Icon: Coffee,
      hoverCls:
        'group-hover:border-amber-500/25 group-hover:bg-amber-500/[0.08] group-hover:text-amber-900 hover:border-amber-500/25 hover:bg-amber-500/[0.08] hover:text-amber-900',
    },
    dinner: {
      Icon: Moon,
      hoverCls:
        'group-hover:border-stone-900 group-hover:bg-stone-900 group-hover:text-white hover:border-stone-900 hover:bg-stone-900 hover:text-white',
    },
  };
  const { Icon, hoverCls } = styles[mealType] || styles.lunch;
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border font-bold uppercase tracking-wider backdrop-blur-sm transition-colors duration-200 ${
        compact ? 'gap-1 px-2.5 py-0.5 text-[10px]' : 'gap-1.5 px-3 py-1 text-[11px]'
      } ${
        muted
          ? SEMANTIC_EXPIRED_CLS
          : `border-stone-200/80 bg-stone-900/[0.04] text-stone-700 ${hoverCls}`
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {formatMealType(mealType)}
    </span>
  );
}

function MealStatusToggle({ mealType, isEating, locked, isUpdating, onEat, onSkip }) {
  const trackRef = useRef(null);
  const eatRef = useRef(null);
  const skipRef = useRef(null);
  const [pill, setPill] = useState({ x: 0, w: 0, h: 0, ready: false });
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    const target = isEating ? eatRef.current : skipRef.current;
    if (!target) return;
    setPill({
      x: target.offsetLeft,
      w: target.offsetWidth,
      h: target.offsetHeight,
      ready: mountedRef.current,
    });
    if (!mountedRef.current) {
      requestAnimationFrame(() => {
        mountedRef.current = true;
      });
    }
  }, [isEating, locked]);

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label={`Meal status for ${formatMealType(mealType)}`}
      title={locked ? (isEating ? 'Closed' : 'Closed') : undefined}
      className={`relative inline-flex items-center gap-1 p-1 ${
        locked ? SEMANTIC_EXPIRED_CONTAINER_CLS : GLASS_CONTAINER_CLS
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-0 top-1 rounded-full border ${
          locked
            ? 'border-stone-200/80 bg-stone-900/[0.07]'
            : 'border-stone-200/90 bg-white shadow-xs'
        } ${
          pill.ready
            ? 'transition-[transform,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
            : ''
        }`}
        style={{
          transform: `translate3d(${pill.x}px, 0, 0)`,
          width: `${pill.w}px`,
          height: `${pill.h}px`,
        }}
      />
      <button
        ref={eatRef}
        type="button"
        disabled={locked || isUpdating}
        aria-pressed={isEating}
        onClick={onEat}
        className={`pw-press relative z-10 min-h-[34px] rounded-full border border-transparent px-3.5 text-xs font-semibold ${
          locked
            ? isEating
              ? 'cursor-not-allowed text-stone-500'
              : 'cursor-not-allowed text-stone-400'
            : isEating
              ? 'text-stone-900 hover:border-emerald-500/35 hover:bg-emerald-500/15 hover:text-emerald-800'
              : 'text-stone-500 hover:border-emerald-500/30 hover:bg-emerald-500/12 hover:text-emerald-800'
        } ${isUpdating ? 'cursor-not-allowed opacity-60' : ''}`}
      >
        Eating
      </button>
      <button
        ref={skipRef}
        type="button"
        disabled={locked || isUpdating}
        aria-pressed={!isEating}
        onClick={onSkip}
        className={`pw-press relative z-10 min-h-[34px] rounded-full border border-transparent px-3.5 text-xs font-semibold ${
          locked
            ? !isEating
              ? 'cursor-not-allowed text-stone-500'
              : 'cursor-not-allowed text-stone-400'
            : !isEating
              ? 'text-stone-900 hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700'
              : 'text-stone-500 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-700'
        } ${isUpdating ? 'cursor-not-allowed opacity-60' : ''}`}
      >
        Skipping
      </button>
    </div>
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
  isCancellingTransfer = false,
}) {
  const countdown = formatCountdown(meal.cutoff_at, nowMs);
  const locked = meal.is_locked || countdown.isLocked;
  const expired = Boolean(meal.is_ended);
  const lockedLabel = expired ? 'Expired' : 'Closed';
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
      className={`group flex h-full flex-col rounded-2xl border p-5 shadow-xs transition-[border-color,background-color] duration-200 ${
        locked
          ? 'border-stone-200/80 bg-stone-50/70'
          : isEating
            ? 'border-stone-200 bg-white hover:border-emerald-500/35'
            : 'border-stone-300/80 bg-stone-50/60 hover:border-rose-500/35'
      }`}
    >
      {/* Single pinned header row so badges never wrap or shift card heights */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <MealSlotBadge mealType={meal.meal_type} muted={locked} />
          <DayTagBadge tag={meal.day_tag} muted={locked} />
        </div>

        {locked ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${SEMANTIC_EXPIRED_CLS}`}
          >
            <Lock className="h-3 w-3" aria-hidden="true" />
            {lockedLabel}
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-stone-200/80 bg-stone-900/[0.04] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-stone-700 backdrop-blur-sm transition-colors duration-200 group-hover:border-emerald-500/25 group-hover:bg-emerald-500/12 group-hover:text-emerald-800">
            Skip to earn {formatRupeesWhole(meal.credit_value_paise)}
          </span>
        )}
      </div>

      <h3 className={`mt-3 text-base font-bold ${locked ? 'text-stone-500' : 'text-stone-900'}`}>
        {formatMealType(meal.meal_type)}{' '}
        <span className={`text-sm font-medium tabular-nums ${locked ? 'text-stone-400' : 'text-stone-500'}`}>
          · {formatTimeWindow(meal.starts_at, meal.ends_at)}
        </span>
      </h3>
      {meal.dietary_options && (
        <p
          className={`mt-0.5 text-xs font-medium transition-colors duration-200 ${
            locked ? 'text-stone-400' : 'text-stone-500 group-hover:text-emerald-700'
          }`}
        >
          Options: {meal.dietary_options}
        </p>
      )}

      <p className={`mt-2 flex-1 text-sm leading-relaxed ${locked ? 'text-stone-400' : 'text-stone-600'}`}>
        {meal.menu_items}
      </p>
      <p className={`mt-1.5 text-xs ${locked ? 'text-stone-400' : 'text-stone-500'}`}>
        Cutoff:{' '}
        <span className={`font-medium tabular-nums ${locked ? 'text-stone-400' : 'text-stone-700'}`}>
          {formatIstTime(meal.cutoff_at)} IST
        </span>
        {meal.meal_type === 'breakfast' ? ' (prev night)' : ''}
      </p>

      {!isEating && meal.skip_reason && !showSkipForm && (
        <div
          className={`animate-fade-in-up mt-3 flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2 text-xs transition-colors duration-200 ${
            locked
              ? 'border-stone-200/80 bg-stone-900/[0.04] text-stone-400'
              : 'border-stone-200/90 bg-stone-100/70 text-stone-700 group-hover:border-rose-500/25 group-hover:bg-rose-50/60 group-hover:text-rose-800'
          }`}
        >
          <span className="font-semibold">
            {SKIP_REASON_LABELS[meal.skip_reason] || meal.skip_reason}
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
              className="pw-press ml-auto rounded-full px-2 py-0.5 font-semibold underline hover:text-rose-700"
            >
              Edit
            </button>
          )}
        </div>
      )}

      {/* Smooth CSS grid-row accordion for Skip / Update Reason */}
      <Collapsible open={showSkipForm && !locked}>
        <form
          onSubmit={handleConfirmSkip}
          className="mt-3 rounded-2xl border border-stone-200/90 bg-stone-50/90 p-3.5"
        >
          <p className="text-xs font-semibold text-stone-800">Quick reason</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SKIP_REASON_OPTIONS.map((opt) => {
              const selected = reason === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setReason(opt.value)}
                  className={`pw-press min-h-[34px] rounded-full border px-3 text-xs font-semibold backdrop-blur-sm ${
                    selected
                      ? 'border-stone-900 bg-stone-900 text-white hover:border-rose-600 hover:bg-rose-600'
                      : 'border-stone-200/80 bg-white/80 text-stone-600 hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <Collapsible open={reason === 'unwell_sick'}>
            <p className="mt-2 flex items-start gap-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/12 px-2.5 py-2 text-[11px] font-medium text-amber-800 backdrop-blur-sm">
              <HeartPulse className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Manager alerted for wellbeing check. Use Complaints → Missed Meal &amp; Care for light
              food or infirmary referral.
            </p>
          </Collapsible>
          <input
            aria-label="Optional skip note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note..."
            className="mt-2 min-h-[40px] w-full rounded-2xl border border-stone-200/80 bg-white/90 px-3 text-xs transition-colors duration-150 hover:border-stone-300"
          />
          <div className="mt-2.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSkipForm(false)}
              className={`min-h-[36px] px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUpdating}
              className="pw-press min-h-[36px] rounded-full border border-stone-900 bg-stone-900 px-4 text-xs font-semibold text-white hover:border-rose-600 hover:bg-rose-600 disabled:opacity-60"
            >
              {isUpdating ? 'Saving...' : 'Confirm Skip'}
            </button>
          </div>
        </form>
      </Collapsible>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200/60 pt-3.5">
        <div className="flex items-center gap-2">
          {locked ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${SEMANTIC_EXPIRED_CLS}`}
            >
              <Lock className="h-3 w-3" aria-hidden="true" />
              {lockedLabel}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/[0.09] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider tabular-nums text-amber-800 backdrop-blur-sm">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {countdown.label}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={expired}
            onClick={() => !expired && onShowQr(meal)}
            aria-label={`Show QR code for ${formatMealType(meal.meal_type)}`}
            title={expired ? 'Meal ended' : undefined}
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center px-2.5 ${
              expired ? SEMANTIC_EXPIRED_BTN_CLS : SEMANTIC_GREEN_BTN_CLS
            }`}
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
          </button>

          {locked &&
            isEating &&
            !meal.has_checked_in &&
            !meal.is_ended &&
            !meal.active_transfer_code &&
            onTransfer && (
              <button
                type="button"
                onClick={() => onTransfer(meal)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Transfer
              </button>
            )}

          <MealStatusToggle
            mealType={meal.meal_type}
            isEating={isEating}
            locked={locked}
            isUpdating={isUpdating}
            onEat={() => {
              setShowSkipForm(false);
              if (!isEating) onToggle(meal.id, 'eating', null, null);
            }}
            onSkip={() => {
              if (isEating) {
                setReason(meal.skip_reason || 'going_home');
                setNote(meal.skip_note || '');
                setShowSkipForm((v) => !v);
              }
            }}
          />
        </div>
      </div>

      {meal.active_transfer_code && (
        <div className="animate-fade-in-up mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-stone-50/80 px-3 py-2 text-xs text-stone-700 transition-colors duration-200 group-hover:border-emerald-500/25 group-hover:bg-emerald-50/60 group-hover:text-emerald-900">
          <span>
            Passed to <strong>{meal.active_transfer_to_name || 'a friend'}</strong> (
            <span className="font-mono font-semibold">{meal.active_transfer_code}</span> ·{' '}
            {meal.active_transfer_status === 'used' ? 'Scanned' : 'Active'})
          </span>
          {meal.active_transfer_status === 'active' && !meal.is_ended && onCancelTransfer && (
            <button
              type="button"
              disabled={isCancellingTransfer}
              onClick={() => onCancelTransfer(meal.active_transfer_id)}
              className={`px-3 py-1 text-[11px] font-semibold ${SEMANTIC_RED_BTN_CLS}`}
            >
              {isCancellingTransfer ? 'Cancelling...' : 'Cancel'}
            </button>
          )}
        </div>
      )}
    </article>
  );
}
