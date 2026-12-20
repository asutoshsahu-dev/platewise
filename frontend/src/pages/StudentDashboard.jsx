import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CalendarDays, QrCode, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { GlassSegmented } from '../components/GlassControls';
import { MealCard } from '../components/MealCard';
import { TransferMealModal } from '../components/TransferMealModal';
import {
  formatIstTime,
  formatMealType,
  formatRupeesFromPaise,
  groupMealsByDate,
} from '../format';

export function StudentDashboard({
  token,
  onShowQr,
  onBalanceChange,
  onNotificationsChange,
  mealRefreshKey = 0,
  externalNotice = null,
  onClearExternalNotice,
}) {
  const [meals, setMeals] = useState([]);
  const [selectedDate, setSelectedDate] = useState('all');
  const [transferMeal, setTransferMeal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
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
      if (timeData?.now_utc) {
        const serverMs = new Date(timeData.now_utc).getTime();
        if (!Number.isNaN(serverMs)) {
          clockOffsetRef.current = serverMs - Date.now();
          setNowMs(serverMs);
        }
      }
      setMeals(upcoming);
      onBalanceChange?.(wallet.balance_paise);
    } catch (err) {
      setError(err.message || 'Failed to load upcoming meals.');
    } finally {
      setLoading(false);
    }
  }, [token, onBalanceChange]);

  useEffect(() => {
    if (externalNotice) {
      setNotice(externalNotice);
      onClearExternalNotice?.();
    }
  }, [externalNotice, onClearExternalNotice]);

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
    setNotice(null);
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
      onNotificationsChange?.();
      if (res.changed) {
        const voteNote =
          res.removed_poll_votes > 0 ? ' Open dish poll vote removed.' : '';
        setNotice({
          tone: res.delta_paise > 0 ? 'emerald' : 'stone',
          text:
            res.delta_paise > 0
              ? `Meal skipped. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} credited.${voteNote}`
              : `Back to eating. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} reversed.`,
        });
      } else if (nextStatus === 'skipped') {
        setNotice({ tone: 'emerald', text: 'Skip reason updated.' });
      } else {
        setNotice({ tone: 'emerald', text: 'Confirmed — your plate is reserved.' });
      }
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not update meal status.' });
      await loadMeals();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCancelTransfer = async (transferId) => {
    if (cancellingTransferId != null) return;
    setNotice(null);
    setCancellingTransferId(transferId);
    try {
      await api.cancelTransfer(token, transferId);
      setNotice({ tone: 'stone', text: 'Transfer cancelled — your QR is active again.' });
      await loadMeals();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not cancel transfer.' });
    } finally {
      setCancellingTransferId(null);
    }
  };

  const nextMeal = meals[0] ?? null;
  const pendingNudgeMeals = meals.filter((m) => m.pending_nudge);
  const dateGroups = groupMealsByDate(meals, nowMs);
  const visibleGroups =
    selectedDate === 'all' ? dateGroups : dateGroups.filter((g) => g.date === selectedDate);

  const dayTabs = [
    { value: 'all', label: `All ${dateGroups.length} Days` },
    ...dateGroups.map((g) => ({ value: g.date, label: g.heading })),
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 pb-24 xl:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Today&apos;s Meals
          </h1>
          <p className="mt-0.5 text-sm text-stone-600">
            Toggle your meals before cutoff to earn mess credits.
          </p>
        </div>

        {nextMeal && (
          <button
            type="button"
            onClick={() => onShowQr(nextMeal)}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            My Meal QR
          </button>
        )}
      </div>

      {pendingNudgeMeals.length > 0 && (
        <div className="mt-4 space-y-2">
          {pendingNudgeMeals.map((nudgeMeal) => (
            <div
              key={`nudge-${nudgeMeal.id}`}
              role="region"
              aria-label={`Confirm ${formatMealType(nudgeMeal.meal_type)}`}
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-500/25 bg-amber-500/12 px-4 py-2.5 backdrop-blur-md"
            >
              <p className="flex items-center gap-2 text-xs font-medium text-amber-800 sm:text-sm">
                <BellRing className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span className="tabular-nums">
                  Please confirm{' '}
                  <strong>{formatMealType(nudgeMeal.meal_type)}</strong> today before{' '}
                  {formatIstTime(nudgeMeal.cutoff_at)}.
                </span>
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={updatingId === nudgeMeal.id}
                  onClick={() => handleToggle(nudgeMeal.id, 'eating')}
                  className="min-h-[34px] whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  I&apos;m Eating
                </button>
                <button
                  type="button"
                  disabled={updatingId === nudgeMeal.id}
                  onClick={() => handleToggle(nudgeMeal.id, 'skipped')}
                  className="min-h-[34px] whitespace-nowrap rounded-full border border-rose-500/25 bg-rose-500/12 px-3.5 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  Skip Meal
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {notice && (
        <div
          role={notice.tone === 'rose' ? 'alert' : 'status'}
          className={`mt-4 rounded-2xl border px-4 py-3 text-sm font-medium backdrop-blur-sm ${
            notice.tone === 'emerald'
              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
              : notice.tone === 'rose'
                ? 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                : 'border-stone-200/70 bg-stone-900/[0.04] text-stone-700'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading ? (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2" role="status" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-stone-200 bg-white" />
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center"
        >
          <p className="text-sm font-medium text-rose-700">{error}</p>
          <button
            type="button"
            onClick={loadMeals}
            className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-full border border-stone-200/80 bg-white/80 px-4 text-sm font-medium text-stone-900 backdrop-blur-md hover:bg-white"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : meals.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-stone-900">No upcoming meals</h2>
          <p className="mt-1 text-sm text-stone-600">Check back once the menu is published.</p>
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          <div className="overflow-x-auto pb-1">
            <GlassSegmented
              ariaLabel="Filter meals by date"
              options={dayTabs}
              value={selectedDate}
              onChange={setSelectedDate}
              size="sm"
              nowrap
            />
          </div>

          {visibleGroups.map((group) => (
            <section key={group.date} className="space-y-3">
              <div className="flex items-center justify-between border-b border-stone-200/80 pb-2">
                <h2 className="pw-heading flex items-center gap-2 text-base font-bold text-stone-900">
                  <CalendarDays className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  {group.heading}
                </h2>
                <span className="rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-2.5 py-0.5 text-xs font-medium tabular-nums text-stone-600">
                  {group.meals.length} {group.meals.length === 1 ? 'meal' : 'meals'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
      )}

      {transferMeal && (
        <TransferMealModal
          token={token}
          meal={transferMeal}
          onTransferred={(res) => {
            setNotice({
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
