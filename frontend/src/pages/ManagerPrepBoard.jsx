import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, QrCode, RefreshCw, Users, Utensils } from 'lucide-react';
import { api } from '../api';
import { DayTagBadge } from '../components/StatusPill';
import {
  formatMealType,
  formatShortDate,
  formatTimeWindow,
  groupMealsByDate,
} from '../format';

export function ManagerPrepBoard({ token, onOpenScanner }) {
  const [meals, setMeals] = useState([]);
  const [selectedMealId, setSelectedMealId] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadMeals = useCallback(async () => {
    setError('');
    try {
      const list = await api.getManagerMeals(token);
      setMeals(list);
      const now = Date.now();
      const upcoming = list
        .filter((m) => new Date(m.ends_at).getTime() >= now)
        .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
      const initial = upcoming[0]?.id ?? list[0]?.id ?? null;
      setSelectedMealId((prev) => prev ?? initial);
    } catch (err) {
      setError(err.message || 'Failed to load meals.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadMeals();
  }, [loadMeals]);

  const loadSummary = useCallback(async () => {
    if (!selectedMealId) return;
    try {
      setSummary(await api.getPrepSummary(token, selectedMealId));
    } catch (err) {
      setError(err.message || 'Failed to load kitchen prep summary.');
    }
  }, [token, selectedMealId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const selectedMeal = meals.find((m) => m.id === selectedMealId) ?? null;
  const upcomingMeals = meals
    .filter((m) => new Date(m.ends_at).getTime() >= Date.now())
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const groupedSchedule = groupMealsByDate(upcomingMeals);

  const servedPct =
    summary && summary.plates_to_cook > 0
      ? Math.min(100, Math.round((summary.checked_in_count / summary.plates_to_cook) * 100))
      : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Kitchen Prep Board
          </h1>
          <p className="mt-0.5 text-sm text-stone-600">
            Exact locked headcounts and live serving pace for the mess counter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {meals.length > 0 && (
            <select
              aria-label="Select meal for prep board"
              value={selectedMealId ?? ''}
              onChange={(e) => setSelectedMealId(Number(e.target.value))}
              className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-3 text-sm font-medium text-stone-900"
            >
              {meals.slice(0, 30).map((m) => (
                <option key={m.id} value={m.id}>
                  {formatShortDate(m.meal_date)} · {formatMealType(m.meal_type)}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={loadSummary}
            aria-label="Refresh prep summary"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white px-3 text-stone-700 hover:bg-stone-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenScanner(selectedMealId)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            Open QR Scanner
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl border border-stone-200 bg-white" />
          ))}
        </div>
      ) : !summary ? (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <Utensils className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">
            No meals scheduled yet. Add a meal in the Menu tab to view headcounts.
          </p>
        </div>
      ) : (
        <>
          <section
            aria-label="Hero kitchen KPIs"
            className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-50/40 p-5 shadow-xs">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                Plates to Cook
              </p>
              <p className="pw-heading mt-2 text-4xl font-extrabold tabular-nums text-stone-900 sm:text-5xl">
                {summary.plates_to_cook}
                <span className="ml-1.5 text-lg font-semibold text-stone-600">Plates</span>
              </p>
              <p className="mt-2 text-xs text-stone-600">
                {summary.eating_count} eating + {summary.guest_passes_count} active guest{' '}
                {summary.guest_passes_count === 1 ? 'pass' : 'passes'}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                Confirmed Eating
              </p>
              <p className="pw-heading mt-2 text-4xl font-extrabold tabular-nums text-stone-900">
                {summary.eating_count}
              </p>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-stone-600">
                <Users className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                Out of {summary.total_students} registered students
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                Confirmed Skipped
              </p>
              <p className="pw-heading mt-2 text-4xl font-extrabold tabular-nums text-stone-900">
                {summary.skipped_count}
              </p>
              <p className="mt-2 text-xs text-stone-600">Opted out before cutoff timer</p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                Live Check-Ins
              </p>
              <p className="pw-heading mt-2 text-4xl font-extrabold tabular-nums text-stone-900">
                {summary.checked_in_count}
                <span className="ml-1 text-base font-medium text-stone-500">
                  / {summary.plates_to_cook} served
                </span>
              </p>
              <div
                className="mt-3 h-2 w-full overflow-hidden rounded-full bg-stone-100"
                role="progressbar"
                aria-valuenow={servedPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Live check-in turnout progress"
              >
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all"
                  style={{ width: `${servedPct}%` }}
                />
              </div>
            </div>
          </section>

          {selectedMeal && (
            <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-stone-900">
                  Selected: {formatShortDate(selectedMeal.meal_date)} ·{' '}
                  {formatMealType(selectedMeal.meal_type)} (
                  {formatTimeWindow(selectedMeal.starts_at, selectedMeal.ends_at)})
                </h2>
                <DayTagBadge tag={selectedMeal.day_tag} />
              </div>
              <p className="mt-1.5 text-sm text-stone-600">
                {selectedMeal.menu_items}
                {selectedMeal.dietary_options ? ` · Options: ${selectedMeal.dietary_options}` : ''}
              </p>
            </section>
          )}

          {groupedSchedule.length > 0 && (
            <section className="mt-6 space-y-5">
              <h2 className="text-lg font-semibold text-stone-900">7-Day Schedule</h2>
              {groupedSchedule.map((group) => (
                <div key={group.date} className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-stone-200 pb-1.5">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                      <CalendarDays className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      {group.heading}
                    </h3>
                    <span className="text-xs font-medium tabular-nums text-stone-500">
                      {group.meals.length} {group.meals.length === 1 ? 'meal' : 'meals'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {group.meals.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMealId(m.id)}
                        className={`rounded-2xl border p-4 text-left transition-colors ${
                          m.id === selectedMealId
                            ? 'border-emerald-500 bg-emerald-50/40'
                            : 'border-stone-200 bg-white hover:border-stone-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                            {formatMealType(m.meal_type)}
                          </span>
                          <DayTagBadge tag={m.day_tag} />
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-xs text-stone-600">{m.menu_items}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
