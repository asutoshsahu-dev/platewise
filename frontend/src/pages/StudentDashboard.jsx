import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CalendarDays, ChevronDown, Info, QrCode, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { Collapsible } from '../components/Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { MealCard } from '../components/MealCard';
import { MealCardsSkeleton } from '../components/Skeletons';
import { TransferMealModal } from '../components/TransferMealModal';
import { useToast } from '../context/ToastContext';
import {
  formatCompactDayLabel,
  formatCountdown,
  formatIstTime,
  formatMealType,
  formatRupeesFromPaise,
  formatRupeesWhole,
  getIstDateStr,
  groupMealsByDate,
} from '../format';

function computeMonthlySaved(wallet, nowMs) {
  const monthPrefix = getIstDateStr(0, nowMs).slice(0, 7);
  const net = (wallet?.transactions || []).reduce((sum, tx) => {
    if (tx.tx_type !== 'opt_out_credit' && tx.tx_type !== 'opt_in_reversal') return sum;
    const txMonth = getIstDateStr(0, new Date(tx.created_at).getTime()).slice(0, 7);
    return txMonth === monthPrefix ? sum + Number(tx.delta_paise || 0) : sum;
  }, 0);
  return Math.max(0, net);
}

export function StudentDashboard({
  token,
  onShowQr,
  onBalanceChange,
  onNavigateWallet,
  onNotificationsChange,
  mealRefreshKey = 0,
}) {
  const { showToast } = useToast();
  const [meals, setMeals] = useState([]);
  const [monthlySavedPaise, setMonthlySavedPaise] = useState(0);
  const [monthlySkippedCount, setMonthlySkippedCount] = useState(0);
  const [selectedDate, setSelectedDate] = useState('all');
  const [guideOpen, setGuideOpen] = useState(false);
  const [transferMeal, setTransferMeal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [cancellingTransferId, setCancellingTransferId] = useState(null);
  const clockOffsetRef = useRef(0);
  const prevMealBoundaryRef = useRef('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadMeals = useCallback(async () => {
    setError('');
    try {
      const [upcoming, wallet, timeData] = await Promise.all([
        api.getUpcomingMeals(token),
        api.getWallet(token),
        api.getServerTime().catch(() => null),
      ]);
      let effectiveNowMs = Date.now() + clockOffsetRef.current;
      if (timeData?.now_utc) {
        const serverMs = new Date(timeData.now_utc).getTime();
        if (!Number.isNaN(serverMs)) {
          clockOffsetRef.current = serverMs - Date.now();
          effectiveNowMs = serverMs;
          setNowMs(serverMs);
        }
      }
      setMeals(upcoming);
      setMonthlySavedPaise(computeMonthlySaved(wallet, effectiveNowMs));
      setMonthlySkippedCount(Number(wallet.skipped_meals_this_month || 0));
      onBalanceChange?.(wallet.balance_paise);
    } catch (err) {
      setError(err.message || 'Failed to load upcoming meals.');
    } finally {
      setLoading(false);
    }
  }, [token, onBalanceChange]);

  useEffect(() => {
    loadMeals();
  }, [loadMeals, mealRefreshKey]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now() + clockOffsetRef.current), 1000);
    const sync = setInterval(() => loadMeals(), 60000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadMeals();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      clearInterval(sync);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadMeals]);

  useEffect(() => {
    if (!meals.length) return;
    const key = meals
      .map(
        (m) =>
          `${m.id}:${nowMs >= new Date(m.cutoff_at).getTime() ? 1 : 0}:${nowMs >= new Date(m.ends_at).getTime() ? 1 : 0}`,
      )
      .join('|');
    if (prevMealBoundaryRef.current && prevMealBoundaryRef.current !== key) {
      prevMealBoundaryRef.current = key;
      loadMeals();
      return;
    }
    prevMealBoundaryRef.current = key;
  }, [nowMs, meals, loadMeals]);

  const handleToggle = async (mealId, nextStatus, skipReason = null, skipNote = null) => {
    setUpdatingId(mealId);
    try {
      const res = await api.setPreference(token, mealId, nextStatus, skipReason, skipNote);
      setMeals((prev) =>
        prev.map((m) =>
          m.id === mealId
            ? {
                ...m,
                status: res.status,
                skip_reason: res.skip_reason,
                skip_note: res.skip_note,
                has_explicit_response: true,
                pending_nudge: false,
              }
            : m,
        ),
      );
      onBalanceChange?.(res.balance_paise);
      if (res.changed) {
        setMonthlySavedPaise((prev) => Math.max(0, prev + Number(res.delta_paise || 0)));
        setMonthlySkippedCount((prev) =>
          Math.max(0, prev + (res.delta_paise > 0 ? 1 : -1)),
        );
      }
      onNotificationsChange?.();
      if (res.changed) {
        const voteNote = res.removed_poll_votes > 0 ? ' Open dish poll vote removed.' : '';
        showToast({
          tone: res.delta_paise > 0 ? 'emerald' : 'stone',
          text:
            res.delta_paise > 0
              ? `Meal skipped. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} credited.${voteNote}`
              : `Back to eating. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} reversed.`,
        });
      } else if (nextStatus === 'skipped') {
        showToast({ tone: 'emerald', text: 'Skip reason updated.' });
      } else {
        showToast({ tone: 'emerald', text: 'Confirmed — your plate is reserved.' });
      }
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not update meal status.' });
      await loadMeals();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCancelTransfer = async (transferId) => {
    if (cancellingTransferId != null) return;
    setCancellingTransferId(transferId);
    try {
      await api.cancelTransfer(token, transferId);
      showToast({ tone: 'stone', text: 'Transfer cancelled — your QR is active again.' });
      await loadMeals();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not cancel transfer.' });
    } finally {
      setCancellingTransferId(null);
    }
  };

  const nextMeal = meals[0] ?? null;
  const nextOpenMeal = meals.find((m) => !m.is_locked && nowMs < new Date(m.cutoff_at).getTime()) ?? null;
  const nextCountdown = nextOpenMeal ? formatCountdown(nextOpenMeal.cutoff_at, nowMs) : null;
  const eatingCount = meals.filter((m) => m.status === 'eating').length;
  const skippedMeals = meals.filter((m) => m.status === 'skipped');
  const skippedCount = skippedMeals.length;
  const skippedRebatePaise = skippedMeals.reduce(
    (sum, m) => sum + Number(m.credit_value_paise || 0),
    0,
  );
  const pendingNudgeMeals = meals.filter((m) => m.pending_nudge);
  const dateGroups = groupMealsByDate(meals, nowMs);
  const visibleGroups =
    selectedDate === 'all' ? dateGroups : dateGroups.filter((g) => g.date === selectedDate);

  const dayTabs = [
    {
      value: 'all',
      label: `All ${dateGroups.length} ${dateGroups.length === 1 ? 'Day' : 'Days'}`,
      mobileLabel: 'All',
    },
    ...dateGroups.map((g) => ({
      value: g.date,
      label: g.heading,
      mobileLabel: formatCompactDayLabel(g.date, nowMs),
    })),
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Today&apos;s Meals
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Toggle Eating or Skipping before each cutoff to earn automatic wallet credits.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadMeals}
            aria-label="Refresh meals"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          {nextMeal && (
            <button
              type="button"
              onClick={() => onShowQr(nextMeal)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap px-4 text-sm font-semibold lg:hidden ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              Meal QR
            </button>
          )}
        </div>
      </div>

      {!loading && !error && meals.length > 0 && (
        <section
          aria-label="Meal summary"
          className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <button
            type="button"
            onClick={() => onNavigateWallet?.()}
            className="pw-press flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-xs hover:border-emerald-300 hover:bg-emerald-50/40"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Monthly Saved
            </p>
            <p className="pw-heading mt-1 text-xl font-extrabold tabular-nums text-emerald-700 sm:text-2xl">
              {formatRupeesFromPaise(monthlySavedPaise)}
            </p>
            <p className="mt-0.5 truncate text-[11px] tabular-nums text-stone-500">
              {monthlySkippedCount} {monthlySkippedCount === 1 ? 'skip' : 'skips'} this month
            </p>
          </button>
          <div className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Upcoming Eating
            </p>
            <p className="pw-heading mt-1 text-xl font-extrabold tabular-nums text-stone-900 sm:text-2xl">
              {eatingCount}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-stone-500">
              {dateGroups.length === 1 ? 'Today' : `Next ${dateGroups.length} days`}
            </p>
          </div>
          <div className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Skipped
            </p>
            <p className="pw-heading mt-1 text-xl font-extrabold tabular-nums text-stone-900 sm:text-2xl">
              {skippedCount}
            </p>
            <p className="mt-0.5 truncate text-[11px] tabular-nums text-stone-500">
              {formatRupeesWhole(skippedRebatePaise)} rebated
            </p>
          </div>
          <div className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Next Cutoff
            </p>
            <p className="pw-heading mt-1 whitespace-nowrap text-[15px] font-extrabold tabular-nums text-amber-700 sm:text-lg xl:text-2xl">
              {nextOpenMeal
                ? nextCountdown?.label.replace(/^Locks in /, '')
                : 'All closed'}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-stone-500">
              {nextOpenMeal ? formatMealType(nextOpenMeal.meal_type) : 'Check back soon'}
            </p>
          </div>
        </section>
      )}

      <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
        <button
          type="button"
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen((v) => !v)}
          className="pw-press flex min-h-[42px] w-full items-center justify-between gap-2 px-4 py-2 text-left text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          <span className="flex items-center gap-2">
            <Info className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            How it works — booking, transfers, voting &amp; complaints
          </span>
          <ChevronDown
            className={`h-4 w-4 text-stone-400 transition-transform duration-200 ${guideOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <Collapsible open={guideOpen}>
          <div className="grid grid-cols-1 gap-2 border-t border-stone-100 px-4 py-3 text-xs text-stone-600 sm:grid-cols-2 lg:grid-cols-4">
            <p>
              <strong className="text-stone-800">Skip &amp; Earn:</strong> Opt out before cutoff to get instant wallet credit.
            </p>
            <p>
              <strong className="text-stone-800">Transfer Pass:</strong> Missed cutoff? Tap Transfer on closed Eating cards to pass your plate.
            </p>
            <p>
              <strong className="text-stone-800">Dish Polls:</strong> Vote nightly 6–10 PM IST (only Eating students count).
            </p>
            <p>
              <strong className="text-stone-800">Issues:</strong> Only you can mark a complaint Resolved once fixed.
            </p>
          </div>
        </Collapsible>
      </div>

      {pendingNudgeMeals.length > 0 && (
        <div className="mt-6 space-y-3">
          {pendingNudgeMeals.map((nudgeMeal) => (
            <div
              key={`nudge-${nudgeMeal.id}`}
              role="region"
              aria-label={`Confirm ${formatMealType(nudgeMeal.meal_type)}`}
              className="animate-fade-in-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-5 py-3.5 backdrop-blur-md"
            >
              <p className="flex items-center gap-2 text-xs font-medium leading-relaxed text-amber-900 sm:text-sm">
                <BellRing className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span className="tabular-nums">
                  Confirm <strong>{formatMealType(nudgeMeal.meal_type)}</strong> before{' '}
                  {formatIstTime(nudgeMeal.cutoff_at)}.
                </span>
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={updatingId === nudgeMeal.id}
                  onClick={() => handleToggle(nudgeMeal.id, 'eating')}
                  className={`min-h-[34px] whitespace-nowrap px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  I&apos;m Eating
                </button>
                <button
                  type="button"
                  disabled={updatingId === nudgeMeal.id}
                  onClick={() => handleToggle(nudgeMeal.id, 'skipped')}
                  className={`min-h-[34px] whitespace-nowrap px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  Skip Meal
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <MealCardsSkeleton />
      ) : error ? (
        <div
          role="alert"
          className="animate-fade-in-up mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center"
        >
          <p className="text-sm font-medium text-rose-700">{error}</p>
          <button
            type="button"
            onClick={loadMeals}
            className={`mt-3 inline-flex min-h-[40px] items-center gap-2 px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : meals.length === 0 ? (
        <div className="animate-fade-in-up mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-stone-900">No upcoming meals</h2>
          <p className="mt-1 text-sm text-stone-600">Check back once the menu is published.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {dateGroups.length > 1 && (
            <div className="overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <GlassSegmented
                ariaLabel="Filter meals by date"
                options={dayTabs}
                value={selectedDate}
                onChange={setSelectedDate}
                size="sm"
                nowrap
              />
            </div>
          )}

          <div key={selectedDate} className="animate-fade-in-up space-y-8">
            {visibleGroups.map((group) => (
              <section key={group.date} className="space-y-4">
                <div className="flex items-center justify-between border-b border-stone-200/80 pb-2.5">
                  <h2 className="pw-heading flex items-center gap-2 text-base font-bold text-stone-900">
                    <CalendarDays className="h-4 w-4 text-stone-500" aria-hidden="true" />
                    {group.heading}
                  </h2>
                  <span className="rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-2.5 py-0.5 text-xs font-medium tabular-nums text-stone-600">
                    {group.meals.length} {group.meals.length === 1 ? 'meal' : 'meals'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {group.meals.map((meal) => (
                    <MealCard
                      key={meal.id}
                      meal={meal}
                      nowMs={nowMs}
                      isUpdating={updatingId === meal.id}
                      onToggle={handleToggle}
                      onShowQr={onShowQr}
                      onTransfer={setTransferMeal}
                      onCancelTransfer={handleCancelTransfer}
                      isCancellingTransfer={cancellingTransferId === meal.active_transfer_id}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      {transferMeal && (
        <TransferMealModal
          token={token}
          meal={transferMeal}
          onTransferred={(res) => {
            showToast({
              tone: 'emerald',
              text: `Passed ${transferMeal.meal_type} QR to ${res.to_user_name} (${res.transfer_code}).`,
            });
            loadMeals();
          }}
          onClose={() => setTransferMeal(null)}
        />
      )}
    </div>
  );
}
