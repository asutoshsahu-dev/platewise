import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Clock, Leaf, QrCode, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { MealCard } from '../components/MealCard';
import { TransferMealModal } from '../components/TransferMealModal';
import { formatIstLiveClock, formatRupeesFromPaise, groupMealsByDate } from '../format';

export function StudentDashboard({ token, onShowQr, onBalanceChange }) {
  const [meals, setMeals] = useState([]);
  const [selectedDate, setSelectedDate] = useState('all');
  const [noShowStats, setNoShowStats] = useState(null);
  const [transferMeal, setTransferMeal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);
  const clockOffsetRef = useRef(0);
  const prevMealBoundaryRef = useRef('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadMeals = useCallback(async () => {
    setError('');
    try {
      const [upcoming, wallet, nudge, timeData] = await Promise.all([
        api.getUpcomingMeals(token),
        api.getWallet(token),
        api.getNoShowStats(token).catch(() => null),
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
      setNoShowStats(nudge);
      onBalanceChange?.(wallet.balance_paise);
    } catch (err) {
      setError(err.message || 'Failed to load upcoming meals.');
    } finally {
      setLoading(false);
    }
  }, [token, onBalanceChange]);

  useEffect(() => {
    loadMeals();
  }, [loadMeals]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now() + clockOffsetRef.current), 1000);
    const sync = setInterval(() => loadMeals(), 60000);
    return () => {
      clearInterval(timer);
      clearInterval(sync);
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
              }
            : m,
        ),
      );
      onBalanceChange?.(res.balance_paise);
      if (res.changed) {
        const voteNote =
          res.removed_poll_votes > 0
            ? ' Your Dish Choice Poll vote for this meal was also removed.'
            : '';
        setNotice({
          tone: res.delta_paise > 0 ? 'emerald' : 'stone',
          text:
            res.delta_paise > 0
              ? `Meal skipped. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} credited to your wallet.${voteNote}`
              : `Back to eating. ${formatRupeesFromPaise(res.delta_paise, { showSign: true })} reversed from your wallet.`,
        });
      } else if (nextStatus === 'skipped') {
        setNotice({ tone: 'emerald', text: 'Skip reason updated.' });
      }
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not update meal status.' });
      await loadMeals();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCancelTransfer = async (transferId) => {
    setNotice(null);
    try {
      await api.cancelTransfer(token, transferId);
      setNotice({ tone: 'stone', text: 'Meal transfer cancelled — your original QR is active again.' });
      await loadMeals();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not cancel transfer.' });
    }
  };

  const nextMeal = meals[0] ?? null;
  const dateGroups = groupMealsByDate(meals, nowMs);
  const visibleGroups =
    selectedDate === 'all'
      ? dateGroups
      : dateGroups.filter((g) => g.date === selectedDate);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 pb-24 xl:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Today&apos;s Meals
          </h1>
          <p className="mt-0.5 text-sm text-stone-600">
            Today + next 3 days (4 days). Eating / Skipping is open now until each meal&apos;s
            cutoff; tomorrow&apos;s Dish Choice Polls open 1 day before (6–10 PM IST) for eating
            students only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold tabular-nums text-stone-700">
            <Clock className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            {formatIstLiveClock(nowMs)}
          </span>
          {nextMeal && (
            <button
              type="button"
              onClick={() => onShowQr(nextMeal)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              My Meal QR
            </button>
          )}
        </div>
      </div>

      {noShowStats && noShowStats.no_show_count > 0 && (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <Leaf className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            <strong>Monthly awareness ({noShowStats.month_label}):</strong>{' '}
            {noShowStats.nudge_message}
          </p>
        </div>
      )}

      {notice && (
        <div
          role={notice.tone === 'rose' ? 'alert' : 'status'}
          className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : notice.tone === 'rose'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-stone-200 bg-white text-stone-700'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading ? (
        <div className="mt-6 space-y-4" role="status" aria-busy="true" aria-label="Loading meals">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl border border-stone-200 bg-white" />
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
            className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-stone-900 border border-stone-200 hover:bg-stone-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : meals.length === 0 ? (
        <div
          role="status"
          className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center"
        >
          <CalendarDays className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-stone-900">No upcoming meals scheduled</h2>
          <p className="mt-1 text-sm text-stone-600">
            Check back once your mess manager publishes the menu.
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div
            role="tablist"
            aria-label="Filter meals by date"
            className="flex gap-2 overflow-x-auto pb-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedDate === 'all'}
              onClick={() => setSelectedDate('all')}
              className={`min-h-[40px] shrink-0 rounded-full border px-4 text-xs font-semibold transition-colors ${
                selectedDate === 'all'
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              All {dateGroups.length} Days
            </button>
            {dateGroups.map((group) => (
              <button
                key={group.date}
                type="button"
                role="tab"
                aria-selected={selectedDate === group.date}
                onClick={() => setSelectedDate(group.date)}
                className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full border px-4 text-xs font-semibold transition-colors ${
                  selectedDate === group.date
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {group.heading}
              </button>
            ))}
          </div>

          {visibleGroups.map((group) => (
            <section key={group.date} className="space-y-3">
              <div className="flex items-center justify-between border-b border-stone-200 pb-2">
                <h2 className="pw-heading flex items-center gap-2 text-lg font-bold text-stone-900">
                  <CalendarDays className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                  {group.heading}
                </h2>
                <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-xs font-medium tabular-nums text-stone-600">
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
              text: `Passed ${transferMeal.meal_type} QR to ${res.to_user_name} (${res.transfer_code}). Zero food wasted!`,
            });
            loadMeals();
          }}
          onClose={() => setTransferMeal(null)}
        />
      )}
    </div>
  );
}
