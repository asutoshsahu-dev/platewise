import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, CalendarDays, CalendarOff, ChevronDown, Info, QrCode, RefreshCw } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { MealCard } from '../components/MealCard';
import { MealCardsSkeleton } from '../components/Skeletons';
import { DayTagBadge } from '../components/StatusPill';
import { useToast } from '../context/ToastContext';

const BulkSkipModal = lazy(() =>
  import('../components/BulkSkipModal').then((m) => ({ default: m.BulkSkipModal })),
);
const RateMealModal = lazy(() =>
  import('../components/RateMealModal').then((m) => ({ default: m.RateMealModal })),
);
const TransferMealModal = lazy(() =>
  import('../components/TransferMealModal').then((m) => ({ default: m.TransferMealModal })),
);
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
  onNavigatePolls,
  onNavigateRequests,
  onNotificationsChange,
  mealRefreshKey = 0,
}) {
  const { showToast } = useToast();
  const cacheKey = userCacheKey(token, 'student-meals-bundle');
  const initialBundle = readCacheData(cacheKey);
  const [meals, setMeals] = useState(() => initialBundle?.meals ?? []);
  const [polls, setPolls] = useState(() => initialBundle?.polls ?? []);
  const [walletBalancePaise, setWalletBalancePaise] = useState(() => initialBundle?.walletBalancePaise ?? 0);
  const [monthlySavedPaise, setMonthlySavedPaise] = useState(() => initialBundle?.monthlySavedPaise ?? 0);
  const [monthlySkippedCount, setMonthlySkippedCount] = useState(() => initialBundle?.monthlySkippedCount ?? 0);
  const [selectedDate, setSelectedDate] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [showBulkSkip, setShowBulkSkip] = useState(false);
  const [transferMeal, setTransferMeal] = useState(null);
  const [ratingMeal, setRatingMeal] = useState(null);
  const [myRatingsByMeal, setMyRatingsByMeal] = useState({});
  const [loading, setLoading] = useState(() => initialBundle === undefined);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [cancellingTransferId, setCancellingTransferId] = useState(null);
  const clockOffsetRef = useRef(0);
  const prevMealBoundaryRef = useRef('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadMeals = useCallback(async (signal) => {
    setError('');
    try {
      const [upcoming, wallet, timeData, pollList, myRatings] = await Promise.all([
        api.getUpcomingMeals(token, { signal }),
        api.getWallet(token, { signal }),
        api.getServerTime().catch(() => null),
        api.getPolls(token, 'all', { signal }).catch(() => []),
        api.getMyMealRatings(token, { signal }).catch(() => []),
      ]);
      if (signal?.aborted) return;
      if (Array.isArray(myRatings)) {
        const rMap = {};
        myRatings.forEach((r) => { rMap[r.meal_id] = r; });
        setMyRatingsByMeal(rMap);
      }
      let effectiveNowMs = Date.now() + clockOffsetRef.current;
      if (timeData?.now_utc) {
        const serverMs = new Date(timeData.now_utc).getTime();
        if (!Number.isNaN(serverMs)) {
          clockOffsetRef.current = serverMs - Date.now();
          effectiveNowMs = serverMs;
          setNowMs(serverMs);
        }
      }
      const nextPolls = Array.isArray(pollList) ? pollList : [];
      const nextBal = Number(wallet.balance_paise || 0);
      const nextSaved = computeMonthlySaved(wallet, effectiveNowMs);
      const nextSkipped = Number(wallet.skipped_meals_this_month || 0);
      writeCache(cacheKey, {
        meals: upcoming,
        polls: nextPolls,
        walletBalancePaise: nextBal,
        monthlySavedPaise: nextSaved,
        monthlySkippedCount: nextSkipped,
      });
      setMeals(upcoming);
      setPolls(nextPolls);
      setWalletBalancePaise(nextBal);
      setMonthlySavedPaise(nextSaved);
      setMonthlySkippedCount(nextSkipped);
      onBalanceChange?.(wallet.balance_paise);
      setSelectedDate((prev) => {
        if (prev) return prev;
        const todayStr = getIstDateStr(0, effectiveNowMs);
        const hasToday = upcoming.some((m) => m.meal_date === todayStr);
        return hasToday ? todayStr : 'all';
      });
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load upcoming meals.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, onBalanceChange, cacheKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadMeals(controller.signal);
    return () => controller.abort();
  }, [loadMeals, mealRefreshKey]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now() + clockOffsetRef.current), 1000);
    const sync = setInterval(() => {
      if (document.visibilityState === 'visible') loadMeals();
    }, 60000);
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
    const target = meals.find((m) => m.id === mealId);
    const prevMeals = meals;
    const prevBal = walletBalancePaise;
    const prevSaved = monthlySavedPaise;
    const prevSkipped = monthlySkippedCount;

    // Optimistic UI update: flip immediately, reconcile or roll back when server responds.
    if (target) {
      const creditDelta =
        target.status !== nextStatus
          ? nextStatus === 'skipped'
            ? Number(target.credit_value_paise || 0)
            : -Number(target.credit_value_paise || 0)
          : 0;
      setMeals((prev) =>
        prev.map((m) =>
          m.id === mealId
            ? {
                ...m,
                status: nextStatus,
                skip_reason: nextStatus === 'skipped' ? skipReason : null,
                skip_note: nextStatus === 'skipped' ? skipNote : null,
                has_explicit_response: true,
                pending_nudge: false,
              }
            : m,
        ),
      );
      if (creditDelta !== 0) {
        const nextBal = Math.max(0, prevBal + creditDelta);
        setWalletBalancePaise(nextBal);
        onBalanceChange?.(nextBal);
        setMonthlySavedPaise(Math.max(0, prevSaved + creditDelta));
        setMonthlySkippedCount(Math.max(0, prevSkipped + (creditDelta > 0 ? 1 : -1)));
      }
    }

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
      setWalletBalancePaise(Number(res.balance_paise || 0));
      if (res.changed) {
        setMonthlySavedPaise(Math.max(0, prevSaved + Number(res.delta_paise || 0)));
        setMonthlySkippedCount(
          Math.max(0, prevSkipped + (res.delta_paise > 0 ? 1 : -1)),
        );
      } else {
        setMonthlySavedPaise(prevSaved);
        setMonthlySkippedCount(prevSkipped);
      }
      onNotificationsChange?.();
      if (res.changed) {
        const voteNote = res.removed_poll_votes > 0 ? ' Open dish poll vote removed.' : '';
        const prevStatus = target?.status;
        const prevReason = target?.skip_reason || null;
        const prevNote = target?.skip_note || null;
        showToast({
          tone: res.delta_paise > 0 ? 'emerald' : 'stone',
          duration: 5500,
          text:
            res.delta_paise > 0
              ? `Meal skipped. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} credited.${voteNote}`
              : `Back to eating. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} reversed.`,
          action:
            prevStatus && prevStatus !== res.status
              ? {
                  label: 'Undo',
                  onClick: () => {
                    void handleToggle(mealId, prevStatus, prevReason, prevNote);
                  },
                }
              : null,
        });
      } else if (nextStatus === 'skipped') {
        showToast({ tone: 'emerald', text: 'Skip reason updated.' });
      } else {
        showToast({ tone: 'emerald', text: 'Confirmed: your plate is reserved.' });
      }
    } catch (err) {
      setMeals(prevMeals);
      setWalletBalancePaise(prevBal);
      setMonthlySavedPaise(prevSaved);
      setMonthlySkippedCount(prevSkipped);
      onBalanceChange?.(prevBal);
      showToast({ tone: 'rose', text: err.message || 'Could not update meal status.' });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCancelTransfer = async (transferId) => {
    if (cancellingTransferId != null) return;
    setCancellingTransferId(transferId);
    try {
      await api.cancelTransfer(token, transferId);
      showToast({ tone: 'stone', text: 'Transfer cancelled: your QR is active again.' });
      await loadMeals();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not cancel transfer.' });
    } finally {
      setCancellingTransferId(null);
    }
  };

  const {
    nextMeal,
    nextOpenMeal,
    nextCountdown,
    eatingCount,
    skippedCount,
    skippedRebatePaise,
    pendingNudgeMeals,
    dateGroups,
    dayTabs,
    openMealsCount,
  } = useMemo(() => {
    const openMeal =
      meals.find((m) => !m.is_locked && nowMs < new Date(m.cutoff_at).getTime()) ?? null;
    const skipped = meals.filter((m) => m.status === 'skipped');
    const groups = groupMealsByDate(meals, nowMs);
    return {
      nextMeal: meals[0] ?? null,
      nextOpenMeal: openMeal,
      nextCountdown: openMeal ? formatCountdown(openMeal.cutoff_at, nowMs) : null,
      eatingCount: meals.filter((m) => m.status === 'eating').length,
      skippedCount: skipped.length,
      skippedRebatePaise: skipped.reduce((sum, m) => sum + Number(m.credit_value_paise || 0), 0),
      pendingNudgeMeals: meals.filter((m) => m.pending_nudge),
      dateGroups: groups,
      dayTabs: [
        ...groups.map((g) => ({
          value: g.date,
          label: formatCompactDayLabel(g.date, nowMs),
          mobileLabel: formatCompactDayLabel(g.date, nowMs),
        })),
        {
          value: 'all',
          label: `All ${groups.length} Days`,
          mobileLabel: 'All',
        },
      ],
      openMealsCount: meals.filter((m) => !m.is_locked && nowMs < new Date(m.cutoff_at).getTime()).length,
    };
  }, [meals, nowMs]);
  const effectiveSelectedDate = selectedDate || dateGroups[0]?.date || 'all';
  const visibleGroups =
    effectiveSelectedDate === 'all'
      ? dateGroups
      : dateGroups.filter((g) => g.date === effectiveSelectedDate);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            My Meals
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Meals are set to Eating by default. Flip to Skip before cutoff to earn credit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {openMealsCount > 0 && (
            <button
              type="button"
              onClick={() => setShowBulkSkip(true)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <CalendarOff className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              Bulk Skip
            </button>
          )}
          <button
            type="button"
            onClick={() => loadMeals()}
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
              Wallet Balance
            </p>
            <p className="pw-heading mt-1 text-xl font-extrabold tabular-nums text-emerald-700 sm:text-2xl">
              {formatRupeesFromPaise(walletBalancePaise)}
            </p>
            <p className="mt-0.5 truncate text-[11px] tabular-nums text-stone-500">
              {formatRupeesWhole(monthlySavedPaise)} from skips · {monthlySkippedCount}{' '}
              {monthlySkippedCount === 1 ? 'skip' : 'skips'}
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
              {formatRupeesWhole(skippedRebatePaise)} from skips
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
            How Meals &amp; Credits Work
          </span>
          <ChevronDown
            className={`h-4 w-4 text-stone-400 transition-transform duration-200 ${guideOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <Collapsible open={guideOpen}>
          <div className="grid grid-cols-1 gap-3 border-t border-stone-100 px-4 py-3.5 text-xs text-stone-600 sm:grid-cols-3">
            <p>
              <strong className="text-stone-900">1. Choose before cutoff</strong>: Mark Eating or Skipping up to 4 days ahead.
            </p>
            <p>
              <strong className="text-stone-900">2. Earn credits on skips</strong>: Skipped meals add instant credit to your wallet.
            </p>
            <p>
              <strong className="text-stone-900">3. Transfer if locked</strong>: Missed the cutoff? Transfer your meal pass to a friend before serving ends.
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
                  Skip window for <strong>{formatMealType(nudgeMeal.meal_type)}</strong> closes at{' '}
                  {formatIstTime(nudgeMeal.cutoff_at)} IST.
                </span>
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={updatingId === nudgeMeal.id}
                  onClick={() => handleToggle(nudgeMeal.id, 'eating')}
                  className={`min-h-[34px] whitespace-nowrap px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  Keep Eating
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
            onClick={() => loadMeals()}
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
                value={effectiveSelectedDate}
                onChange={setSelectedDate}
                size="sm"
                nowrap
              />
            </div>
          )}

          <div key={effectiveSelectedDate} className="animate-fade-in-up space-y-8">
            {visibleGroups.map((group) => {
              const dayTag =
                group.meals.find((m) => m.day_tag === 'exam_week')?.day_tag ??
                group.meals.find((m) => m.day_tag && m.day_tag !== 'normal')?.day_tag ??
                null;
              return (
              <section key={group.date} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="pw-heading flex items-center gap-2 text-base font-bold text-stone-900">
                      <CalendarDays className="h-4 w-4 text-stone-500" aria-hidden="true" />
                      {group.heading}
                    </h2>
                    {dayTag && <DayTagBadge tag={dayTag} />}
                  </div>
                  <span className="rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-2.5 py-0.5 text-xs font-medium tabular-nums text-stone-600">
                    {group.meals.length} {group.meals.length === 1 ? 'meal' : 'meals'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {group.meals.map((meal) => {
                    const matchedPoll =
                      polls.find(
                        (p) =>
                          p.meal_date === meal.meal_date &&
                          p.meal_type === meal.meal_type &&
                          p.poll_kind !== 'weekly_swap',
                      ) || null;
                    return (
                      <MealCard
                        key={meal.id}
                        meal={meal}
                        poll={matchedPoll}
                        nowMs={nowMs}
                        isUpdating={updatingId === meal.id}
                        myRating={myRatingsByMeal[meal.id] || null}
                        onToggle={handleToggle}
                        onShowQr={onShowQr}
                        onRateMeal={setRatingMeal}
                        onTransfer={setTransferMeal}
                        onCancelTransfer={handleCancelTransfer}
                        onNavigatePolls={onNavigatePolls}
                        isCancellingTransfer={cancellingTransferId === meal.active_transfer_id}
                      />
                    );
                  })}
                </div>
              </section>
              );
            })}
          </div>
        </div>
      )}

      {showBulkSkip && (
        <Suspense fallback={null}>
          <BulkSkipModal
            token={token}
            meals={meals}
            nowMs={nowMs}
            onCompleted={(res) => {
              showToast({
                tone: res.skipped_count > 0 ? 'emerald' : 'stone',
                text: `Skipped ${res.skipped_count} ${res.skipped_count === 1 ? 'meal' : 'meals'} · +${formatRupeesFromPaise(res.total_credited_paise)} credited.`,
              });
              loadMeals();
              onNotificationsChange?.();
            }}
            onNavigateRequests={onNavigateRequests}
            onClose={() => setShowBulkSkip(false)}
          />
        </Suspense>
      )}

      {ratingMeal && (
        <Suspense fallback={null}>
          <RateMealModal
            token={token}
            meal={ratingMeal}
            onRated={(mealId, saved) => {
              setMyRatingsByMeal((prev) => ({ ...prev, [mealId]: saved }));
            }}
            onClose={() => setRatingMeal(null)}
          />
        </Suspense>
      )}

      {transferMeal && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </div>
  );
}
