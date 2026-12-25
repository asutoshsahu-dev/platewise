import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Coffee,
  HeartPulse,
  Lock,
  QrCode,
  Send,
  Star,
  Sun,
  Sunrise,
  Moon,
  Vote,
} from 'lucide-react';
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

export function MealSlotBadge({ mealType, muted = false, compact = false }) {
  const icons = {
    breakfast: Sunrise,
    lunch: Sun,
    snacks: Coffee,
    dinner: Moon,
  };
  const Icon = icons[mealType] || Sun;
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border font-bold uppercase ${
        compact
          ? 'gap-1 px-2 py-0.5 text-[10px] tracking-wide'
          : 'gap-1.5 px-2.5 py-0.5 text-[11px] tracking-wider'
      } ${
        muted
          ? 'border-stone-200/70 bg-stone-100/70 text-stone-400'
          : 'border-stone-200/80 bg-stone-100 text-stone-700'
      }`}
    >
      <Icon
        className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} shrink-0 ${
          muted ? 'text-stone-400' : 'text-stone-500'
        }`}
        aria-hidden="true"
      />
      {compact && mealType === 'snacks' ? 'Snacks' : formatMealType(mealType)}
    </span>
  );
}

function DietaryDotTags({ dietaryOptions, muted = false }) {
  if (!dietaryOptions) return null;
  const raw = String(dietaryOptions);
  const tags = [];
  if (/veg/i.test(raw)) tags.push({ key: 'veg', label: 'Veg', dot: 'bg-emerald-600', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' });
  if (/egg/i.test(raw)) tags.push({ key: 'egg', label: 'Egg', dot: 'bg-amber-500', cls: 'border-amber-200 bg-amber-50 text-amber-800' });
  if (/non[- ]?veg/i.test(raw)) tags.push({ key: 'nv', label: 'Non-Veg', dot: 'bg-rose-600', cls: 'border-rose-200 bg-rose-50 text-rose-700' });
  if (!tags.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {tags.map((t) => (
        <span
          key={t.key}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
            muted ? 'border-stone-200/80 bg-stone-100 text-stone-400' : t.cls
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${muted ? 'bg-stone-300' : t.dot}`} aria-hidden="true" />
          {t.label}
        </span>
      ))}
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
      title={locked ? 'Closed' : undefined}
      className={`relative inline-flex items-center gap-1 p-1 ${
        locked ? SEMANTIC_EXPIRED_CONTAINER_CLS : GLASS_CONTAINER_CLS
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-0 top-1 rounded-full border shadow-xs ${
          locked
            ? 'border-stone-200/80 bg-stone-900/[0.07]'
            : isEating
              ? 'border-emerald-600 bg-emerald-600'
              : 'border-rose-200 bg-rose-50'
        } ${
          pill.ready
            ? 'transition-[transform,width,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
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
        className={`pw-press relative z-10 min-h-[38px] rounded-full border border-transparent px-3.5 text-xs font-semibold sm:min-h-[34px] ${
          locked
            ? isEating
              ? 'cursor-not-allowed text-stone-500'
              : 'cursor-not-allowed text-stone-400'
            : isEating
              ? 'text-white hover:bg-emerald-700/90'
              : 'text-stone-600 hover:bg-emerald-500/12 hover:text-emerald-800'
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
        className={`pw-press relative z-10 min-h-[38px] rounded-full border border-transparent px-3.5 text-xs font-semibold sm:min-h-[34px] ${
          locked
            ? !isEating
              ? 'cursor-not-allowed text-stone-500'
              : 'cursor-not-allowed text-stone-400'
            : !isEating
              ? 'text-rose-700 hover:bg-rose-100/80'
              : 'text-stone-600 hover:bg-rose-500/10 hover:text-rose-700'
        } ${isUpdating ? 'cursor-not-allowed opacity-60' : ''}`}
      >
        Skip
      </button>
    </div>
  );
}

export function MealCard({
  meal,
  poll = null,
  nowMs,
  isUpdating,
  myRating = null,
  onToggle,
  onShowQr,
  onRateMeal,
  onTransfer,
  onCancelTransfer,
  onNavigatePolls,
  isCancellingTransfer = false,
}) {
  const countdown = formatCountdown(meal.cutoff_at, nowMs);
  const locked = meal.is_locked || countdown.isLocked;
  const expired = Boolean(meal.is_ended);
  const startsMs = new Date(meal.starts_at).getTime();
  const endsMs = new Date(meal.ends_at).getTime();
  const servingNow = nowMs >= startsMs && nowMs < endsMs;
  const msUntilStart = startsMs - nowMs;
  const showStartingSoon = !expired && !servingNow && msUntilStart > 0 && msUntilStart <= 12 * 3600 * 1000;
  const minsUntilStart = Math.max(1, Math.ceil(msUntilStart / 60000));
  const startLabel =
    minsUntilStart >= 60
      ? `Starts in ${Math.floor(minsUntilStart / 60)}h ${minsUntilStart % 60}m`
      : `Starts in ${minsUntilStart}m`;
  const lockedLabel = expired ? 'Ended' : servingNow ? 'Serving Now' : 'Closed';
  const isEating = meal.status === 'eating';
  const cutoffMs = new Date(meal.cutoff_at).getTime();
  // Show amber countdown strictly inside the final 60 minutes before cutoff.
  const showLiveCountdown = !locked && cutoffMs - nowMs > 0 && cutoffMs - nowMs <= 60 * 60 * 1000;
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
      className={`flex h-full flex-col rounded-2xl border p-5 shadow-xs sm:p-6 ${
        locked
          ? 'border-stone-200/80 bg-stone-50/70'
          : isEating
            ? 'border-stone-200 bg-white'
            : 'border-rose-200 bg-rose-50/20'
      }`}
    >
      {/* Clean single header row: slot pill + dietary dot tags on left, status badge on right */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <MealSlotBadge mealType={meal.meal_type} muted={locked} />
          <DietaryDotTags dietaryOptions={meal.dietary_options} muted={locked} />
          {!isEating && (
            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-rose-500/25 bg-rose-500/12 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-rose-700">
              Skipped (+{formatRupeesWhole(meal.credit_value_paise)})
            </span>
          )}
        </div>

        {meal.has_checked_in ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/35 bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
            {meal.checked_in_at ? `Ate · ${formatIstTime(meal.checked_in_at)}` : 'Already Ate ✓'}
          </span>
        ) : servingNow ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
            Serving Now
          </span>
        ) : locked ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              expired
                ? 'border-rose-500/20 bg-rose-500/10 text-rose-700'
                : SEMANTIC_EXPIRED_CLS
            }`}
          >
            <Lock className="h-3 w-3" aria-hidden="true" />
            {lockedLabel}
          </span>
        ) : showLiveCountdown ? (
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-amber-800">
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            {countdown.label}
          </span>
        ) : isEating ? (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-emerald-800 backdrop-blur-sm">
            Skip to earn {formatRupeesWhole(meal.credit_value_paise)}
          </span>
        ) : null}
      </div>

      {/* Exact serving time cleanly prominent (slot name is already in the badge above) */}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h3 className={`text-base font-bold tabular-nums ${locked && !servingNow ? 'text-stone-500' : 'text-stone-900'}`}>
          {formatTimeWindow(meal.starts_at, meal.ends_at)}
        </h3>
        {showStartingSoon && (
          <span
            className={`text-[11px] font-semibold tabular-nums ${
              minsUntilStart <= 60 ? 'text-amber-700' : 'text-stone-500'
            }`}
          >
            {startLabel}
          </span>
        )}
      </div>

      <p className={`mt-2.5 flex-1 text-sm leading-relaxed ${locked ? 'text-stone-400' : 'text-stone-600'}`}>
        {meal.menu_items}
      </p>

      {poll && poll.status === 'open' && !poll.is_not_open_yet && !poll.is_locked ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] px-3 py-2 text-xs">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-semibold text-amber-900">
              <Vote className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              Voting Open · Closes {formatIstTime(poll.closes_at)}
            </p>
            {poll.my_option_id && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-emerald-800">
                You voted:{' '}
                <strong>
                  {poll.options?.find((o) => o.id === poll.my_option_id)?.label || 'Selected'}
                </strong>{' '}
                (editable until close)
              </p>
            )}
          </div>
          {onNavigatePolls && (
            <button
              type="button"
              onClick={onNavigatePolls}
              className="pw-press inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50"
            >
              {poll.my_option_id ? 'Change Vote' : 'Vote Now'}
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      ) : poll && poll.status === 'closed' && poll.winning_label ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 text-xs text-emerald-950">
          <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
            Student&apos;s Choice Winner
          </span>
          <span className="font-semibold">{poll.winning_label}</span>
        </div>
      ) : meal.is_poll_slot ? (
        <p className="mt-2 inline-flex w-fit items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
          <Vote className="h-3 w-3 text-emerald-700" aria-hidden="true" />
          Flex Poll Slot
        </p>
      ) : null}

      {!isEating && meal.skip_reason && !showSkipForm && (
        <div
          className={`animate-fade-in-up mt-3 flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2 text-xs transition-colors duration-200 ${
            locked
              ? 'border-stone-200/80 bg-stone-900/[0.04] text-stone-400'
              : 'border-rose-200/80 bg-rose-50/70 text-rose-800'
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
          className="mt-3 rounded-2xl border border-rose-200/80 bg-rose-50/50 p-3.5"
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
                      ? 'border-rose-500/25 bg-rose-500/12 text-rose-700 hover:bg-rose-500/20'
                      : 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600 hover:bg-white/75'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <Collapsible open={reason === 'unwell_sick'}>
            <p className="mt-2.5 flex items-start gap-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/12 px-3 py-2 text-[11px] font-medium leading-relaxed text-amber-800 backdrop-blur-sm">
              <HeartPulse className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Manager alerted. Use Care for light food or infirmary help.
            </p>
          </Collapsible>
          <input
            aria-label="Optional skip note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note..."
            className="mt-2 min-h-[40px] w-full rounded-2xl border border-stone-200/80 bg-white/90 px-3 text-xs"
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
              className="pw-press min-h-[36px] rounded-full border border-stone-200/80 bg-white px-4 text-xs font-semibold text-stone-800 shadow-xs hover:border-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-60"
            >
              {isUpdating ? 'Saving...' : 'Confirm Skip'}
            </button>
          </div>
        </form>
      </Collapsible>

      <div
        className={`mt-4 flex flex-col gap-2.5 border-t border-stone-200/60 pt-3.5 xl:flex-row xl:flex-wrap xl:items-center ${
          locked ? 'xl:justify-end' : 'xl:justify-between'
        }`}
      >
        {!locked && (
          <span className="text-xs font-medium tabular-nums text-stone-500">
            Skip before{' '}
            <span className="font-semibold text-stone-700">{formatIstTime(meal.cutoff_at)} IST</span>
            {meal.meal_type === 'breakfast' ? ' (prev night)' : ''}
          </span>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 xl:justify-end">
          <button
            type="button"
            disabled={expired}
            onClick={() => !expired && onShowQr(meal)}
            aria-label={`Show QR code for ${formatMealType(meal.meal_type)}`}
            title={expired ? 'Meal ended' : 'My Meal QR'}
            className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold ${
              expired ? SEMANTIC_EXPIRED_BTN_CLS : SEMANTIC_GREEN_BTN_CLS
            }`}
          >
            <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
            {isEating && !expired && <span className="hidden sm:inline">QR</span>}
          </button>

          {meal.has_checked_in && onRateMeal && (
            <button
              type="button"
              disabled={Boolean(myRating)}
              onClick={() => onRateMeal(meal)}
              className={`inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-full border px-3 text-xs font-semibold ${
                myRating
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-amber-300 bg-white text-amber-800 hover:bg-amber-50'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${myRating ? 'fill-amber-400 text-amber-500' : ''}`} aria-hidden="true" />
              {myRating ? `${myRating.rating}★ Rated` : 'Rate'}
            </button>
          )}

          {locked &&
            isEating &&
            !meal.has_checked_in &&
            !meal.is_ended &&
            !meal.active_transfer_code &&
            onTransfer && (
              <button
                type="button"
                onClick={() => onTransfer(meal)}
                className="pw-press inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-800 backdrop-blur-sm hover:border-emerald-500/40 hover:bg-emerald-500/25"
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
        <div className="animate-fade-in-up mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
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
